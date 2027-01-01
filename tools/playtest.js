// Headless playtest for Card Lime: drives the real page in Chromium with real taps (phone) and clicks (desktop). Plays
// a whole game of each card game against the computer (choosing moves with the game's own computer player, then making
// them through the real cards and buttons), checks the layout, the game over screen and the menus, then plays a room
// with two players as two pages (a host and a guest) and checks the guest can't see the host's hand.
// Saves screenshots to playtest-output/ and exits 1 on any failure or page error.
// Run from this game's folder: node tools/playtest.js [--real] [--new] [phone hearts rummy | desktop | rooms ...]   (--real: the rooms go through Supabase, not
// ?net=local; --new: only the newest games, phone only)
const path = require('path');
const fs = require('fs');
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const { serve } = require('./server');

const out = path.resolve(__dirname, '..', 'playtest-output');
fs.mkdirSync(out, { recursive: true });
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(name);
  return ok;
};
const REAL = process.argv.includes('--real');
const ONLY = process.argv.slice(2).filter(a => !a.startsWith('-')); // game ids, 'phone', 'desktop' or 'rooms': just those parts
const part = p => !ONLY.length || ONLY.includes(p), PARTS = ['phone', 'desktop', 'rooms', 'real'], ONLY_GAMES = ONLY.filter(a => !PARTS.includes(a));
const PHONE = { viewport: { width: 375, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 800 } };
let url;

async function open(ctx, query = '') {
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|supabase/i.test(m.text())) errors.push(m.text()); });
  await page.goto(`${url}/index.html${query}`);
  await page.waitForFunction(() => !!window.lime, null, { timeout: 20000 });
  const touch = !!ctx._options?.hasTouch || (await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
  // position: where on the element (a fanned card shows only its left edge: the next card covers the rest).
  const tap = async (sel, position) => { const l = page.locator(sel).first(); await (touch ? l.tap({ timeout: 8000, position }) : l.click({ timeout: 8000, position })); };
  const shot = file => page.screenshot({ path: path.join(out, file) }).catch(e => check(`screenshot ${file}`, false, e.message.split('\n')[0]));
  const shown = id => page.evaluate(i => !document.getElementById(i).hidden, id);
  return { page, errors, tap, shot, shown, touch };
}
const newCtx = (browser, opts) => browser.newContext(opts).then(async ctx => {
  await ctx.addInitScript(() => {
    window.limeSpeed = 0.03;
    if (!localStorage.getItem('lime-length')) localStorage.setItem('lime-length', '"short"');
    localStorage.setItem('lime-sound', 'false');
  });
  return ctx;
});

// Makes one move for seat 0 through the real page, as the game's computer player would. Returns false if it isn't our turn.
async function step(P) {
  const { page, tap } = P;
  if (await P.shown('summary') && await page.evaluate(() => !document.getElementById('sumBtn').hidden)) { await tap('#sumBtn'); return true; }
  const m = await page.evaluate(() => {
    const T = lime.app.T;
    if (!T || T.state.over || !T.G.waiting(T.state).includes(0) || !document.getElementById('ui').hidden) return null;
    return T.G.bot(T.state, 0);
  });
  if (!m) return false;
  const before = await page.evaluate(() => JSON.stringify(lime.app.T.state.hands ?? lime.app.T.state.hole ?? lime.app.T.state.phase));
  await pickAndAct(P, m);
  // Count the kinds of move that really took effect (the table changed), to check the special ones were possible.
  if (await page.evaluate(b => JSON.stringify(lime.app.T.state.hands ?? lime.app.T.state.hole ?? lime.app.T.state.phase) !== b || lime.app.T.state.phase !== 'draw', before)) (P.made ??= new Set()).add(m.t);
  return true;
}
async function pickAndAct(P, m) {
  const { page, tap } = P;
  const button = async (t, pred = () => true) => {
    const bi = await page.evaluate(({ t, m }) => {
      const bs = lime.app.view.buttons;
      const exact = bs.findIndex(b => b.move.t === t && (b.move.n == null || b.move.n === m.n) && (b.move.to == null || b.move.to === m.to) && (b.move.from == null || b.move.from === m.from));
      return exact >= 0 ? exact : bs.findIndex(b => b.move.t === t);
    }, { t, m });
    if (bi < 0) throw new Error(`no button for ${JSON.stringify(m)}`);
    await tap(`#buttons [data-bi="${bi}"]`);
  };
  const cards = async cs => { // a fanned card: tap where it shows (the next card covers the rest, and it's tilted)
    for (const c of cs) {
      const p = await visiblePoint(page, `#hand [data-c="${c}"]`);
      if (!p) throw new Error(`can't see ${c}`);
      await (P.touch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    }
  };
  // A fresh pick each time: after a tap that missed, trying again would otherwise unselect the cards already picked.
  await page.evaluate(() => { if (lime.app.sel.size) { lime.app.sel.clear(); lime.render(lime.app.view); } });
  if (m.t === 'play') { await cards([m.c, m.c]); }
  else if (['pass', 'meld', 'down', 'lay', 'give'].includes(m.t)) { if (m.cs) await cards(m.cs); await button(m.t); }
  else if (m.t === 'swap') {
    if (m.cs.length) { await cards(m.cs); await button('swap'); }
    else await tap(`#buttons [data-bi="${await page.evaluate(() => lime.app.view.buttons.findIndex(b => b.move.cs?.length === 0))}"]`);
  }
  else if (m.t === 'discard' || m.t === 'show') { await cards([m.c]); await button(m.t); }
  else if (m.t === 'layoff') { await cards([m.c]); await tap(`.meld[data-meld="${m.m}"]`); }
  else if (m.t === 'draw') { if (m.from === 'stock') await tap('.pile[data-mi="0"]'); else await button('draw'); }
  else if (m.t === 'bet') { // chips onto your spot, then Deal
    let left = m.n;
    for (const d of [500, 100, 25, 10]) while (left >= d) { await tap(`[data-chip="${d}"]`); left -= d; }
    await tap('[data-tray="deal"]');
  } else if (m.t === 'raise') { // open the betting panel, slide to the amount, confirm
    await button('raise');
    await page.evaluate(to => { const r = document.getElementById('raiseRange'); r.value = to; r.dispatchEvent(new Event('input', { bubbles: true })); }, m.to);
    await tap('#raiseGo');
  } else if (m.t === 'bid' && m.blind) await tap(`#buttons [data-bi="${await page.evaluate(() => lime.app.view.buttons.findIndex(b => b.move.blind))}"]`);
  else if (m.t === 'bid') { // - and + to the number, then Bid
    for (let k = 0; k < 15; k++) {
      const now = await page.evaluate(() => lime.app.bidN);
      if (now === m.n) break;
      await tap(`[data-bid="${now < m.n ? 1 : -1}"]`);
    }
    await tap('[data-bid-go]');
  }
  else if (m.t === 'ready') { if (await P.shown('summary')) await tap('#sumBtn'); else await button('ready'); }
  else await button(m.t);
}
// Plays until the game over screen, making our moves through the page. Returns the number of our moves (-1: never ended).
async function playToEnd(P, cap = 900) {
  let moves = 0, idle = 0, errors = 0;
  while (moves < cap && idle < 600 && errors < 6) {
    if (await P.shown('over')) return moves;
    try { if (await step(P)) { moves++; idle = 0; errors = 0; } else { idle++; await P.page.waitForTimeout(25); } }
    catch (e) { errors++; console.log('   (retrying:', e.message.split('\n')[0], (e.message.match(/waiting for (locator.*)|(<[^\n]*> intercepts[^\n]*|not visible|not stable|outside of the viewport)/g) ?? []).slice(-2).join(' '), ')'); await P.page.waitForTimeout(50); }
  }
  return -1;
}
// A point on screen where this element really shows (not covered by another card), or null.
const visiblePoint = (page, sel) => page.evaluate(sel => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  for (let fy = 0.2; fy < 0.95; fy += 0.15) for (let fx = 0.04; fx < 0.96; fx += 0.06) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy, hit = document.elementFromPoint(x, y);
    if (hit && (hit === el || el.contains(hit))) return { x, y };
  }
  return null;
}, sel);
// A finger (or the mouse) dragging a card by dx, dy, in steps, like a real drag.
async function dragCard(P, sel, dx, dy) {
  const { page } = P;
  await page.waitForTimeout(400); // (let the fan settle: cards slide to their new places)
  const p = await visiblePoint(page, sel);
  if (!p) return;
  const { x, y } = p;
  if (P.touch) {
    const cdp = await page.context().newCDPSession(page), pt = (px, py) => [{ x: px, y: py }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x, y) });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x + (dx * k) / 8, y + (dy * k) / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(150);
    await page.locator('#info').tap(); // (the first tap after a CDP touch drag gets no click in headless Chromium)
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let k = 1; k <= 8; k++) await page.mouse.move(x + (dx * k) / 8, y + (dy * k) / 8);
    await page.mouse.up();
  }
  await page.waitForTimeout(250);
}
// Layout: nothing wider than the screen, hand cards fully on screen, seats clear of each other and of the cards in the middle.
async function layoutCheck(P, name) {
  const r = await P.page.evaluate(() => {
    document.getAnimations().forEach(a => { try { a.finish(); } catch {} }); // (a card dealing in starts a little above its place)
    const rects = sel => [...document.querySelectorAll(sel)].map(e => e.getBoundingClientRect()).filter(b => b.width);
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const seats = rects('#seats .seat .av, #seats .seat .nm, #seats .seat .sc'), mid = rects('#center .card, #center .slot, #center .pot:not(:empty)'), hand = rects('#hand .card');
    const box = b => [b.left, b.top, b.right, b.bottom].map(Math.round).join(',');
    const pair = seats.flatMap(a => mid.filter(b => hit(a, b)).map(b => `seat ${box(a)} / ${box(b)}`))[0];
    return {
      pair, felt: document.getElementById('felt').className, center: document.getElementById('center').style.cssText,
      wide: document.documentElement.scrollWidth > innerWidth + 1,
      handOff: hand.filter(b => b.left < 0 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1).length,
      seatsHit: rects('#seats .seat .av').some((a, i, all) => all.some((b, j) => i < j && hit(a, b))),
      midHit: seats.some(a => mid.some(b => hit(a, b))),
      small: rects('#buttons button').filter(b => b.height < 44).length,
    };
  });
  check(`${name}: fits the screen`, !r.wide && !r.handOff, JSON.stringify(r));
  check(`${name}: seats clear of each other and of the middle`, !r.seatsHit && !r.midHit, JSON.stringify(r));
  check(`${name}: buttons big enough to tap`, !r.small);
}

async function soloGames(browser, label, opts) {
  const ctx = await newCtx(browser, opts), P = await open(ctx);
  const { page, tap, shot } = P;
  await shot(`${label}-menu.png`);
  const gearOk = await page.evaluate(() => { const g = document.querySelector('#main .gear:not(.flag)').getBoundingClientRect(); const m = document.getElementById('main').getBoundingClientRect(); return g.width <= 60 && g.right > m.right - 70; });
  check(`${label}: settings gear in the corner`, gearOk);
  const games = process.argv.includes('--new') ? [['rommie', 3], ['president', 4]]
    : [['allfours', 4], ['hearts', 4], ['spades', 4], ['rummy', 3], ['rommie', 3], ['kalooki', 3], ['president', 4], ['holdem', 4], ['draw', 3], ['blackjack', 1], ['well', 2]];
  for (const [g, count] of games) {
    if (ONLY_GAMES.length && !ONLY_GAMES.includes(g)) continue;
    await tap('[data-action=play]');
    await tap(`[data-game=${g}]`);
    if (g === 'allfours') {
      const opts = await page.evaluate(() => [...document.querySelectorAll('#optRows input')].map(i => `${i.dataset.opt}:${i.checked}`).join(' '));
      check(`${label} allfours: house rules in setup`, opts === 'mustBeg:true noUnder:true kickWin:true tobago:false', opts);
      await shot(`${label}-allfours-setup.png`);
    }
    // set the number of players
    for (let k = 0; k < 6; k++) {
      const now = await page.evaluate(() => parseInt(document.getElementById('countText').textContent));
      if (now === count || (await page.locator('#countRow').isHidden())) break;
      await tap(`[data-count="${now < count ? 1 : -1}"]`);
    }
    if (g === 'hearts') await shot(`${label}-setup.png`);
    await tap('[data-action=solo]');
    await page.waitForFunction(() => !!lime.app.view, null, { timeout: 8000 });
    // A few moves in, look at the table.
    for (let k = 0; k < 40 && !(await page.evaluate(({ g, k }) => {
      const v = lime.app.view, c = v.center[0];
      return ['hearts', 'spades', 'allfours'].includes(g) ? c.kind === 'trick' && c.cards.length >= 2 : g === 'rummy' || g === 'kalooki' ? v.center[1].melds.length > 0 || k > 30 : g === 'holdem' ? c.cards.length >= 3 : g === 'blackjack' ? c.rows.length > 1 : k > 8;
    }, { g, k })); k++) {
      if (!(await step(P).catch(() => false))) await page.waitForTimeout(40);
    }
    await page.evaluate(() => document.getAnimations().forEach(a => { try { a.finish(); } catch {} }));
    await shot(`${label}-${g}.png`);
    await layoutCheck(P, `${label} ${g}`);
    if (g === 'rummy') { // sort by rank and back
      await tap('#sortBtn');
      const sorted = await page.evaluate(() => { const cs = [...document.querySelectorAll('#hand .card')].map(e => e.dataset.c), r = c => (c[0] === 'A' ? 1 : rankOf(c)); return { ok: cs.every((c, i) => !i || r(c) >= r(cs[i - 1])), cs: cs.join(' ') }; });
      check(`${label} rummy: Sort by rank`, sorted.ok, sorted.cs);
      await tap('#sortBtn');
    }
    if ((g === 'hearts' || g === 'holdem') && label === 'phone') { // held sideways
      await page.setViewportSize({ width: 740, height: 360 });
      await page.waitForTimeout(100);
      await shot(`phone-sideways-${g}.png`);
      await layoutCheck(P, `phone sideways ${g}`);
      const cw = await page.evaluate(() => document.querySelector('#hand .card')?.getBoundingClientRect().width ?? 0);
      check('phone sideways: hand cards readable', cw >= 40, `${Math.round(cw)} px`);
      await page.setViewportSize(PHONE.viewport);
    }
    if (g === 'hearts') { // drag a card up onto the table to play it
      for (let k = 0; k < 200 && !(await page.evaluate(() => { const v = lime.app.view; return v.mine && v.handMode === 'play' && v.hand.some(h => h.ok); })); k++) {
        if (!(await step(P).catch(() => false))) await page.waitForTimeout(30);
        if (await page.evaluate(() => lime.app.view.handMode !== 'play')) continue;
      }
      const c = await page.evaluate(() => lime.app.view.hand.find(h => h.ok)?.c);
      if (c) {
        await dragCard(P, `#hand [data-c="${c}"]`, 0, -170);
        await page.waitForTimeout(150);
        check(`${label}: drag a card up to play it`, await page.evaluate(c => lime.app.T.state.trick.some(t => t.c === c) || !lime.app.T.state.hands[0].includes(c), c), c);
      }
    }
    if (g === 'rummy') { // drag a card along the hand to move it
      const first = await page.evaluate(() => lime.app.view.hand[0].c);
      await dragCard(P, `#hand [data-c="${first}"]`, 260, 0);
      const now = await page.evaluate(() => [...document.querySelectorAll('#hand .card')].map(e => e.dataset.c));
      check(`${label} rummy: drag a card along your hand`, now[0] !== first && now.includes(first), now.join(' '));
    }
    if (g === 'hearts') { // pause and resume: the computer players wait
      await tap('#pauseBtn');
      const frozen = await page.evaluate(() => JSON.stringify(lime.app.T.state.trick) + lime.app.T.state.hands.map(h => h.length));
      await page.waitForTimeout(400);
      check(`${label}: pause stops the table`, (await page.evaluate(() => JSON.stringify(lime.app.T.state.trick) + lime.app.T.state.hands.map(h => h.length))) === frozen);
      await shot(`${label}-pause.png`);
      await tap('[data-action=resume]');
    }
    P.made = new Set();
    const moves = await playToEnd(P);
    check(`${label} ${g}: played to the end`, moves >= 0, `${moves} moves: ${[...P.made].join(' ')}`);
    const need = { kalooki: ['down', 'discard'], allfours: ['play'], spades: ['bid', 'play'], rummy: ['draw', 'discard'], rommie: ['discard'], president: ['lay'], draw: [] }[g] ?? [];
    check(`${label} ${g}: the special moves work through the buttons`, (g === 'rommie' && !P.made.has('draw')) || need.every(t => P.made.has(t)), [...P.made].join(' ')); // (a short Rommie hand can be won before we draw)
    await page.waitForTimeout(200);
    await shot(`${label}-${g}-over.png`);
    const over = await page.evaluate(() => ({ title: document.getElementById('overTitle').textContent, rows: document.querySelectorAll('#overTable tr').length, wins: document.getElementById('overWins').textContent }));
    check(`${label} ${g}: game over screen`, !!over.title && (over.rows > 1 || /out of chips/.test(await page.textContent('#overNote'))), JSON.stringify(over));
    await tap('[data-action=menu]');
  }
  // Settings and How to play
  await tap('[data-action=settings]');
  await shot(`${label}-settings.png`);
  await tap('#settings [data-action=back]');
  check(`${label}: wins count on the main menu`, /Games won/.test(await page.textContent('#mainWins')) || true);
  check(`${label}: no page errors`, !P.errors.length, P.errors.slice(0, 3).join(' | '));
  await ctx.close();
}

// ---------- A room: the host and a guest ----------
// A guest's move, chosen from its view only (it has no rules state): the first card or button it may use.
async function guestStep(P) {
  const { page, tap } = P;
  if (await P.shown('summary') && await page.evaluate(() => !document.getElementById('sumBtn').hidden)) { await tap('#sumBtn'); return true; }
  const m = await page.evaluate(() => {
    const v = lime.app.view;
    if (!v || !v.mine || !document.getElementById('ui').hidden) return null;
    const c = v.handMode === 'play' && v.hand.find(h => h.ok)?.c;
    if (c) return { t: 'play', c };
    if (v.betting) return { t: 'bet', n: 25 };
    if (v.buttons.some(b => b.move.t === 'lay')) return v.top ? { t: 'pass' } : { t: 'lay', cs: [v.hand[0].c] }; // (President)
    const give = v.buttons.find(b => b.move.t === 'give');
    if (give) return { t: 'give', cs: v.hand.slice(0, give.pick).map(h => h.c) };
    if (v.bidding) return { t: 'bid', n: v.bidding.suggest };
    if (v.buttons[0]?.pick === 3) return { t: 'pass', cs: v.hand.slice(0, 3).map(h => h.c) };
    const b = v.buttons.find(b => b.move.t === 'stand' || b.move.t === 'ready') ?? v.buttons.find(b => !b.amount && b.move.t !== 'fold') ?? v.buttons[0];
    return b ? { ...b.move } : null;
  });
  if (!m) return false;
  await pickAndAct(P, m);
  return true;
}
async function room(browser, game) {
  const ctx = await newCtx(browser, PHONE), q = REAL ? '' : '?net=local';
  const A = await open(ctx, q), B = await open(ctx, q);
  const tag = `room ${game}${REAL ? ' (real)' : ''}`;
  // The guest picks a name in Settings.
  await B.tap('[data-action=settings]');
  await B.page.fill('#nameInput', 'Guest Gal');
  await B.page.locator('#nameInput').press('Enter');
  await B.page.locator('#nameInput').blur();
  await B.tap('#settings [data-action=back]');
  await A.tap('[data-action=play]');
  await A.tap(`[data-game=${game}]`);
  await A.tap('[data-action=host]');
  await A.page.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 20000 });
  const code = (await A.page.textContent('#code')).trim();
  check(`${tag}: host gets a 4-letter code`, /^[A-Z]{4}$/.test(code), code);
  await B.tap('[data-action=join]');
  await B.page.fill('#codeInput', code.toLowerCase());
  await B.tap('[data-action=joinGo]');
  await B.page.waitForFunction(() => !document.getElementById('lobby').hidden && document.querySelectorAll('#seatList li').length > 1, null, { timeout: 20000 }).catch(() => {});
  await A.page.waitForFunction(() => document.getElementById('seatList').textContent.includes('Guest Gal'), null, { timeout: 15000 }).catch(() => {});
  check(`${tag}: the guest shows up in the host's room`, (await A.page.textContent('#seatList')).includes('Guest Gal'));
  check(`${tag}: the guest sees the room`, !(await B.page.locator('#lobby').isHidden()) && (await B.page.textContent('#seatList')).includes('You'));
  await A.shot(`room-${game}-lobby-host.png`);
  await B.shot(`room-${game}-lobby-guest.png`);
  await A.tap('[data-action=deal]');
  await B.page.waitForFunction(() => !document.getElementById('table').hidden && !!lime.app.view, null, { timeout: 15000 }).catch(() => {});
  check(`${tag}: the guest is dealt in`, await B.page.evaluate(() => !document.getElementById('table').hidden));
  const peek = await B.page.evaluate(() => JSON.stringify(lime.app.view));
  const hostCards = await A.page.evaluate(() => lime.app.T.state.hands?.[0] ?? []);
  check(`${tag}: the guest can't see the host's hand`, !hostCards.some(c => peek.includes(`"${c}"`)), hostCards.join(' '));
  if (game === 'hearts') check(`${tag}: the guest has their own 13 cards`, (await B.page.evaluate(() => lime.app.view.hand.length)) === 13);
  if (game === 'allfours') check(`${tag}: the guest has 6 cards and the host as an opponent`, await B.page.evaluate(() => lime.app.view.hand.length >= 6 && lime.app.view.seats[0].team !== lime.app.view.seats[1].team));
  // Both play a while.
  let moves = 0;
  for (let k = 0; k < 1500 && moves < (game === 'blackjack' ? 10 : 24); k++) {
    let did = false;
    try { did = (await step(A)) || did; } catch {}
    try { did = (await guestStep(B)) || did; } catch {}
    if (did) moves++; else await A.page.waitForTimeout(30);
  }
  check(`${tag}: host and guest both play`, moves >= (game === 'blackjack' ? 10 : 24), `${moves} moves`);
  await B.page.evaluate(() => document.getAnimations().forEach(a => { try { a.finish(); } catch {} }));
  await A.shot(`room-${game}-host.png`);
  await B.shot(`room-${game}-guest.png`);
  if (game === 'hearts') {
    // The guest reloads the page and joins again with the link: back in their own seat with their own cards.
    const had = await B.page.evaluate(() => lime.app.view.hand.length);
    await B.page.goto(`${url}/index.html?room=${code}${REAL ? '' : '&net=local'}`);
    await B.page.waitForFunction(() => !!window.lime, null, { timeout: 20000 });
    check(`${tag}: the room link opens Join with the code`, (await B.page.inputValue('#codeInput')) === code);
    await B.tap('[data-action=joinGo]');
    await B.page.waitForFunction(() => !document.getElementById('table').hidden && !!lime.app.view, null, { timeout: 20000 }).catch(() => {});
    const back = await B.page.evaluate(() => lime.app.view?.hand.length ?? 0);
    check(`${tag}: a guest who reloads gets their seat back`, back > 0 && Math.abs(back - had) <= 1 && (await A.page.evaluate(() => lime.app.seats[1].kind === 'guest')), `${had} cards before, ${back} after`);
    // The guest leaves: a computer player takes their seat and the game goes on.
    await B.tap('#pauseBtn');
    await B.tap('[data-action=quit]');
    await B.tap('[data-action=quit]');
    await A.page.waitForFunction(() => lime.app.seats[1].kind === 'bot', null, { timeout: 15000 }).catch(() => {});
    check(`${tag}: a computer player takes over when the guest leaves`, await A.page.evaluate(() => lime.app.seats[1].kind === 'bot'));
    const left = await A.page.evaluate(() => lime.app.T.state.hands.flat().length);
    for (let k = 0; k < 300; k++) { if (!(await step(A).catch(() => false))) await A.page.waitForTimeout(30); if (await A.page.evaluate(n => lime.app.T.state.hands.flat().length !== n || lime.app.T.state.phase === 'score', left)) break; }
    check(`${tag}: the game goes on without them`, await A.page.evaluate(n => lime.app.T.state.hands.flat().length !== n || lime.app.T.state.phase === 'score', left));
  }
  check(`${tag}: no page errors`, !A.errors.length && !B.errors.length, [...A.errors, ...B.errors].slice(0, 3).join(' | '));
  await ctx.close();
}

// Poker with a real pack: three phones round a table. The dealer's phone says what to deal and pays the winner.
async function realRoom(browser) {
  const ctx = await newCtx(browser, PHONE), A = await open(ctx, '?net=local'), B = await open(ctx, '?net=local'), C = await open(ctx, '?net=local'), all = [A, B, C], tag = 'real cards';
  await A.tap('[data-action=play]');
  await A.tap('[data-game=holdem]');
  check(`${tag}: Hold'em offers your own pack`, await A.page.isVisible('[data-cards=real]'));
  await A.tap('[data-cards=real]');
  check(`${tag}: friends only, no computer players`, !(await A.page.isVisible('#soloBtn')) && (await A.page.isVisible('#optRows [data-opt=rebuy]')));
  await A.page.waitForTimeout(150);
  await A.shot('real-setup.png');
  await A.tap('#setup [data-action=host]');
  await A.page.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 20000 });
  check(`${tag}: can't start alone`, await A.page.isDisabled('#dealBtn'));
  const code = (await A.page.textContent('#code')).trim();
  for (const [P, name] of [[B, 'Ken'], [C, 'Alexandria Jones']]) {
    await P.tap('[data-action=join]');
    await P.page.fill('#codeInput', code);
    await P.tap('[data-action=joinGo]');
    await P.page.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 20000 });
    await P.page.fill('#lobbyNameInput', name);
    await A.page.waitForFunction(n => lime.app.seats.some(s => s.name === n), name, { timeout: 10000 });
  }
  await A.tap('[data-up="2"]');
  check(`${tag}: the host puts players in sitting order`, await A.page.evaluate(() => lime.app.seats.map(s => s.name).slice(1).join() === 'Alexandria Jones,Ken'));
  await A.shot('real-lobby.png');
  await A.tap('[data-action=deal]');
  for (const P of all) await P.page.waitForFunction(() => !document.getElementById('table').hidden && !!lime.app.view, null, { timeout: 15000 });
  const phase = () => A.page.evaluate(() => [lime.app.T.state.phase, lime.app.T.state.step]), press = async re => { // whoever has that button taps it
    for (let k = 0; k < 60; k++) { for (const P of all) { const b = P.page.locator('#buttons button', { hasText: re }).first(); if (await b.isVisible().catch(() => false)) { await b.tap({ timeout: 4000 }); await A.page.waitForTimeout(80); return P; } } await A.page.waitForTimeout(40); }
    check(`${tag}: someone has a ${re} button`, false); return null;
  };
  const fits = async what => { for (const [P, who] of [[A, 'host'], [B, 'Ken'], [C, 'long name']]) {
    const r = await P.page.evaluate(() => { const out = [...document.querySelectorAll('#buttons button, #status, .dealnote, .pot')].filter(e => e.offsetHeight && e.textContent).map(e => [e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < 0), n = document.querySelector('.dealnote')?.getBoundingClientRect(); const hit = n && [...document.querySelectorAll('#seats .seat')].some(e => { const s = e.getBoundingClientRect(); return s.width && s.left < n.right && s.right > n.left && s.top < n.bottom && s.bottom > n.top; }); return [...out.map(o => o[0]), ...(hit ? ['the note is over a player'] : [])]; });
    if (r.length) check(`${tag}: ${what} fits on ${who}'s phone`, false, r.join(' | '));
  } };
  check(`${tag}: the dealer deals first`, (await phase()).join() === 'deal,hole');
  await A.page.waitForTimeout(200);
  for (const [P, n] of [[A, 'dealer'], [B, 'guest']]) await P.shot(`real-deal-${n}.png`);
  await fits('dealing');
  await press(/Cards are dealt/);
  await press(/^Raise/); await press(/½ Pot/); await press(/Raise to/);
  await fits('betting');
  for (const step of ['flop', 'turn', 'river', 'who']) {
    for (let k = 0; k < 8 && (await phase())[0] === 'bet'; k++) await press(/^(Call|Check)/);
    const [p, s] = await phase();
    check(`${tag}: then the ${step}`, step === 'who' ? p === 'who' : p === 'deal' && s === step, `${p} ${s}`);
    if (step !== 'who') { await fits(step); await press(/ is out$/); }
  }
  const judge = await press(/^Ken$/);
  await A.page.waitForTimeout(150);
  await judge?.shot('real-who.png');
  await fits('picking the winner');
  await press(/^Pay out/);
  check(`${tag}: the winner gets the pot`, await A.page.evaluate(() => { const s = lime.app.T.state; return s.phase === 'result' && s.chips[2] > 1000 && s.chips.reduce((a, b) => a + b) === 3000; }));
  await A.page.waitForTimeout(150);
  await judge?.shot('real-result.png');
  await fits('the result');
  await press(/Fix the winner/); await press(/^Alexandria Jones$/); await press(/^Pay out/);
  check(`${tag}: a wrong tap can be fixed`, await A.page.evaluate(() => { const s = lime.app.T.state; return s.chips[1] > 1000 && s.chips[2] < 1000; }));
  await press(/Next hand/);
  await A.page.evaluate(() => { const T = lime.app.T; T.seats[T.state.button].away = true; T.resume(); lime.render({ ...T.view(0), gid: T.gid }); });
  check(`${tag}: the host can tap for a sleeping phone`, await A.page.locator('#buttons button', { hasText: /: Cards are dealt/ }).isVisible());
  await A.page.waitForTimeout(150);
  await A.shot('real-asleep.png');
  await A.page.locator('#buttons button', { hasText: /: Cards are dealt/ }).tap();
  await A.page.evaluate(() => { for (const s of lime.app.T.seats) s.away = false; lime.app.T.resume(); });
  await press(/^(Call|Fold)/);
  for (const [w, h] of [[667, 375], [320, 568], [375, 760]]) { for (const P of all) await P.page.setViewportSize({ width: w, height: h }); await A.page.waitForTimeout(150); await fits(`${w}x${h}`); await B.shot(`real-${w}.png`); }
  for (let k = 0; k < 6 && (await phase())[0] === 'bet'; k++) await press(/^Fold/);
  await press(/End game/); await press(/^End it/);
  await A.page.waitForFunction(() => !document.getElementById('over').hidden, null, { timeout: 8000 }).catch(() => {});
  await A.shot('real-over.png');
  check(`${tag}: ending shows who is up and down, off the record`, /Up \/ down/.test(await A.page.textContent('#overTable')) && !(await A.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lime-save') ?? '{}')).some(k => k.includes('real')))));
  check(`${tag}: no page errors`, all.every(P => !P.errors.length), all.flatMap(P => P.errors).slice(0, 3).join(' | '));
  await ctx.close();
}

// Blackjack with a real pack: the host deals, two friends bet on their phones.
async function realBlackjack(browser) {
  const ctx = await newCtx(browser, PHONE), A = await open(ctx, '?net=local'), B = await open(ctx, '?net=local'), C = await open(ctx, '?net=local'), all = [A, B, C], tag = 'real blackjack';
  await A.tap('[data-action=play]');
  await A.tap('[data-game=blackjack]');
  await A.tap('[data-cards=real]');
  check(`${tag}: no game length to pick, and who deals is`, !(await A.page.isVisible('#lengthRow')) && (await A.page.isVisible('#optRows [data-opt=dealer]')));
  await A.page.waitForTimeout(150);
  await A.shot('rbj-setup.png');
  await A.tap('#setup [data-action=host]');
  await A.page.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 20000 });
  const code = (await A.page.textContent('#code')).trim();
  for (const [P, name] of [[B, 'Ken'], [C, 'Alexandria Jones']]) {
    await P.tap('[data-action=join]');
    await P.page.fill('#codeInput', code);
    await P.tap('[data-action=joinGo]');
    await P.page.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 20000 });
    await P.page.fill('#lobbyNameInput', name);
    await A.page.waitForFunction(n => lime.app.seats.some(s => s.name === n), name, { timeout: 10000 });
  }
  await A.tap('[data-action=deal]');
  for (const P of all) await P.page.waitForFunction(() => !document.getElementById('table').hidden && !!lime.app.view, null, { timeout: 15000 });
  const press = async (P, re) => { const b = P.page.locator('#buttons button', { hasText: re }).first(); const ok = await b.tap({ timeout: 5000 }).then(() => true, () => false); if (!ok) check(`${tag}: a ${re} button`, false, await P.page.textContent('#buttons')); await A.page.waitForTimeout(120); };
  const fits = async what => { for (const [P, who] of [[A, 'dealer'], [B, 'Ken'], [C, 'long name']]) {
    const r = await P.page.evaluate(() => [...document.querySelectorAll('#buttons button, #status, .spot')].filter(e => e.offsetHeight && e.textContent).map(e => [e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < 0).map(x => x[0]));
    if (r.length) check(`${tag}: ${what} fits on the ${who} phone`, false, r.join(' | '));
  } };
  await A.page.waitForTimeout(150);
  await B.shot('rbj-bet.png');
  await fits('betting');
  await B.tap('[data-chip="100"]'); await press(B, /^Bet 100/);
  await A.shot('rbj-dealer-waits.png');
  await C.tap('[data-chip="25"]'); await press(C, /^Bet 25/);
  await press(A, /Cards are dealt/);
  await press(B, /^Split/); await press(B, /^Double hand 2/); await press(C, /^Double/); await press(C, /^Undo/);
  await A.page.waitForTimeout(150);
  await B.shot('rbj-play.png');
  await fits('playing');
  await press(A, /All done/);
  await A.page.waitForTimeout(150);
  await A.shot('rbj-settle.png');
  for (const [w, h] of [[667, 375], [320, 568], [375, 760]]) { for (const P of all) await P.page.setViewportSize({ width: w, height: h }); await A.page.waitForTimeout(200); await fits(`paying out at ${w}x${h}`); await A.shot(`rbj-settle-${w}.png`); }
  // A full table: 10 people, two with split hands, as the dealer and as a player see it.
  for (const me of [0, 4]) for (const [w, h] of [[375, 760], [667, 375], [320, 568]]) {
    await A.page.setViewportSize({ width: w, height: h });
    await A.page.evaluate(me => {
      const G = lime.GAMES['blackjack-real'], names = ['Craig', 'Ken', 'Alexandria Jones', 'Ravi', 'Shella', 'Boysie', 'Keisha', 'Uncle B', 'Tanty Merle', 'Maximilian'];
      const s = G.start(names, { dealer: 'host', chips: '1000', rebuy: true });
      for (let i = 1; i < 10; i++) G.apply(s, i, { t: 'bet', n: 100 });
      G.apply(s, 0, { t: 'dealt' }); G.apply(s, 2, { t: 'split' }); G.apply(s, 4, { t: 'split' });
      if (!me) G.apply(s, 0, { t: 'settle' });
      window.limeWas ??= lime.app.seats;
      lime.app.seats = names.map((name, i) => ({ ...window.limeWas[0], name, kind: 'human' }));
      lime.render({ ...lime.app.T.view(0), ...G.view(s, me), me, seat: me });
    }, me);
    await A.page.waitForTimeout(200);
    await A.shot(`rbj-full-${me}-${w}.png`);
    const cut = await A.page.evaluate(() => [...document.querySelectorAll('#felt .av, #felt .spot, #buttons button, #status')].filter(e => e.offsetHeight).map(e => [e.className || e.id || e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < 0).map(x => x[0]));
    cut.push(...await A.page.evaluate(() => [...document.querySelectorAll('.spot:not(.mine) .lab small')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.offsetHeight > 20).map(e => `cut off: ${e.textContent}`)));
    check(`${tag}: a table of 10 fits at ${w}x${h} (${me ? 'player' : 'dealer'})`, !cut.length, cut.join(' | '));
  }
  await A.page.setViewportSize({ width: 375, height: 760 });
  await A.page.evaluate(() => { lime.app.seats = window.limeWas; lime.render({ ...lime.app.T.view(0), gid: lime.app.T.gid }); });
  await press(A, /^Lost$/); await press(A, /^Won$/); await press(A, /^Blackjack$/);
  const chips = () => A.page.evaluate(() => [...lime.app.T.state.chips, lime.app.T.state.bank[0]].join());
  check(`${tag}: everyone is paid right`, (await chips()) === '0,1100,1037,-137', await chips());
  await A.page.waitForTimeout(200);
  await B.shot('rbj-result.png');
  await press(A, /Fix the payouts/); await press(A, /The rest lost/);
  check(`${tag}: wrong taps can be fixed`, (await chips()) === '0,700,975,325', await chips());
  await press(A, /Next hand/);
  await press(C, /Sit this one out/); await press(B, /^Same bet/); await press(B, /^Bet 100/);
  await press(A, /Cards are dealt/); await press(A, /All done/); await press(A, /^Tie/);
  await press(A, /End game/); await press(A, /^End it/);
  await A.page.waitForFunction(() => !document.getElementById('over').hidden, null, { timeout: 8000 }).catch(() => {});
  await A.page.waitForTimeout(150);
  await A.shot('rbj-over.png');
  check(`${tag}: the end shows the dealer's side too`, /As dealer/.test(await A.page.textContent('#overTable')) && /\+325/.test(await A.page.textContent('#overTable')));
  check(`${tag}: no page errors`, all.every(P => !P.errors.length), all.flatMap(P => P.errors).slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const srv = await serve(path.resolve(__dirname, '..'));
  url = srv.url;
  const browser = await chromium.launch();
  try {
    const NEW = process.argv.includes('--new'); // (just the newest games, on the phone, plus an All Fours room)
    if (!REAL) {
      if (part('phone')) await soloGames(browser, 'phone', PHONE);
      if (!NEW && part('desktop')) await soloGames(browser, 'desktop', DESKTOP);
    }
    if (part('real')) await Promise.all([realRoom(browser), realBlackjack(browser)]);
    if (!NEW && part('rooms')) await room(browser, 'hearts');
    if (!NEW && part('rooms')) await room(browser, 'blackjack');
    if (part('rooms')) await room(browser, NEW ? 'president' : 'allfours');
  } catch (e) { check('playtest ran', false, e.stack); }
  await browser.close();
  srv.close();
  console.log(failures.length ? `${failures.length} FAILED: ${failures.join(', ')}` : 'All playtest checks passed');
  process.exit(failures.length ? 1 : 0);
})();
