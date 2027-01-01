// Card Lime: the table on screen. Draws any game's view (js/table.js) on an oval table in a wooden rim: everyone's
// avatar round the edge with you at the bottom, the cards in the middle, your hand fanned along the bottom, and the
// controls for what you can do (buttons, poker's betting panel, blackjack's chip tray, the Spades bid picker). It also
// does the motion: dealing, flips, chips sliding to the pot, call-outs for the big moments, reactions in rooms and
// confetti. Anything a player typed goes in with textContent only, and cards are drawn from checked codes, so a host
// can't inject anything into a guest's page. Loads after ui.js, and uses its app, send, sfx and settings.
const CARD_RE = /^([2-9TJQKA][SHDCshdc]|\*[1-4])$/; // (lowercase suits and jokers: Kalooki's two packs)
const REACTIONS = ['👍', '😂', '😮', '😡', '🔥', '👏', 'Hang ah Jack!', 'Play nah!', 'Nice one!', 'Oh gosh!', 'Watch me now', 'Good game'];
const CHIP_COLORS = [[500, '#7a2ad0'], [100, '#222'], [25, '#1f9a4a'], [10, '#2a6ad0'], [1, '#d8283c']];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const T_ = ms => ms * Math.min(1, testSpeed * 4); // (the playtest speeds animations up)
const text = (tag, cls, t) => { const el = document.createElement(tag); el.className = cls; el.textContent = t ?? ''; return el; };
const rel = (v, seat) => (seat - v.me + v.seats.length) % v.seats.length;
const initials = name => String(name).replace(/ \(\d\)$/, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const hue = name => [...String(name)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const centerOf = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

function cardEl(c, tag = 'div', extra = '') {
  const el = document.createElement(tag);
  if (!CARD_RE.test(c)) { el.className = `card back ${extra}`; return el; }
  el.dataset.c = c;
  if (isJoker(c)) {
    el.className = `card joker ${extra}`;
    el.dataset.s = '★';
    el.innerHTML = '<span class="r">JOKER</span><span class="b">★</span>';
    el.setAttribute('aria-label', 'Joker');
    return el;
  }
  const su = suitOf(c);
  el.className = `card ${isRed(c) ? 'red' : ''} ${'JQK'.includes(c[0]) ? 'face' : ''} ${extra}`;
  el.dataset.s = SUIT_SYM[su];
  el.innerHTML = `<span class="r">${rankText(c)}</span><span class="s">${SUIT_SYM[su]}</span><span class="b">${'JQK'.includes(c[0]) ? c[0] : SUIT_SYM[su]}</span>`;
  el.setAttribute('aria-label', `${rankText(c)} of ${SUIT_NAME[su]}`);
  return el;
}
// A little stack of chips (biggest first, at most 5) and the amount.
function chipStack(n, label = true) {
  const el = text('span', 'stack');
  let left = n, k = 0;
  for (const [d, c] of CHIP_COLORS) while (left >= d && k < 5) { const i = document.createElement('i'); i.style.setProperty('--c', c); el.append(i); left -= d; k++; }
  if (label) el.append(String(n));
  return el;
}
// Where seat k (counted clockwise from you) sits round the rim: you at the bottom, the others from your left over the
// top to your right. Trick games use the whole side; the others keep to the upper part, leaving the middle for cards.
function angleOf(v, r) {
  if (r === 0) return 270;
  const m = v.seats.length - 1, j = r - 1, [a, b] = v.layout === 'ring' || m >= 4 ? [180, 0] : m === 2 ? [140, 40] : [155, 25];
  return m === 1 ? 90 : a - (j * (a - b)) / (m - 1);
}

// ---------- Drawing ----------
function render(v) {
  const prev = app.view, before = snapshot(), fresh = !prev || prev.gid !== v.gid;
  app.view = v;
  const codes = v.hand.map(h => h.c);
  for (const c of [...app.sel]) if (!codes.includes(c)) app.sel.delete(c);
  if (fresh || prev.handMode !== v.handMode) app.sel.clear();
  if (v.handMode === 'play' && app.sel.size > 1) app.sel.clear();
  if (fresh) { app.order = null; app.panel = null; app.bjBet = 0; app.keys = new Map(); app.fxSeen = v.deal > 1 ? Math.max(0, ...v.fx.map(e => e.id)) : 0; }
  if (!v.mine) app.panel = null;
  if (v.bidding && app.bidFor !== v.deal) { app.bidFor = v.deal; app.bidN = v.bidding.suggest; }

  $('info').textContent = v.info ?? '';
  $('roomTag').hidden = app.mode === 'solo';
  $('roomTag').textContent = app.code ?? '';
  $('reactBtn').hidden = app.mode === 'solo';
  drawSeats(v);
  drawCenter(v);
  drawHand(v);
  drawControls(v);
  const out = v.out && app.mode !== 'solo', me = v.seats[v.me];
  const teach = v.mine && v.handMode === 'play' && !v.bidding && v.hand.some(h => h.ok) && !app.sel.size && !settings.oneTap && !store.get('lime-taught', false) ? ' · Tap a card, then tap it again (or drag it up)' : ''; // once, until the first card played
  $('status').textContent = out ? `You're out in ${ordinal(v.out)} place. Watching to the end.` : (v.status ?? '') + teach;
  $('status').classList.toggle('mine', !!v.mine);
  const crowded = v.layout !== 'bj' && isCrowd(v); // your seat isn't drawn then, so it's said here
  $('handNote').textContent = [v.layout === 'bj' || crowded || $('felt').classList.contains('compact') ? me.score : '', crowded && me.bet ? `Bet ${me.bet}` : '', crowded && me.dealer ? 'You deal' : '', v.handNote].filter(Boolean).join(' · '); // (your score, when your avatar isn't on the table)
  drawSummary(v);
  layout();
  animate(prev, v, before, fresh);
  playFx(v);
  if (v.mine && !prev?.mine) sfx.turn();
  if (v.over && app.overShown !== v.gid) { app.overShown = v.gid; setTimeout(() => showOver(v), 1100 * testSpeed); }
  else if (v.out && app.mode === 'solo' && app.overShown !== v.gid) { app.overShown = v.gid; app.T.stop(); setTimeout(() => showOver(v), 1200 * testSpeed); }
}

function drawSeats(v) {
  const box = $('seats');
  box.replaceChildren();
  if (v.layout === 'bj') return; // blackjack: each player's spot is in the middle, facing the dealer
  const n = v.seats.length;
  for (let r = 0; r < n; r++) {
    const k = (v.me + r) % n, s = v.seats[k];
    const el = text('div', `seat${r ? '' : ' me'}${s.turn ? ' turn' : ''}${s.dim ? ' dim' : ''}${s.team != null ? ` team${s.team}` : ''}`);
    el.dataset.seat = k;
    const av = text('div', 'av', initials(s.name)); // names are player input: text only
    av.style.setProperty('--h', hue(s.name));
    if (s.dealer) av.append(text('span', 'badge', 'D'));
    if (s.away || s.bot) av.append(text('span', 'cpu', s.away ? 'AWAY' : 'CPU'));
    el.append(av, text('div', 'nm', r ? s.name : 'You'));
    if (s.score) { const [, n, unit] = /^(.*?)( chips)?$/.exec(s.score), sc = text('div', 'sc', n); if (unit) sc.append(text('span', 'unit', unit)); el.append(sc); }
    if (s.sub) el.append(text('div', 'sub', s.sub));
    if (r && s.cards > 0) { const cnt = text('span', 'cnt', String(s.cards)); cnt.setAttribute('aria-label', `${s.cards} cards`); av.append(cnt); } // (a card back with the count)
    if (r && Array.isArray(s.cards)) { const mini = text('div', 'mini up'); for (const c of s.cards) mini.append(cardEl(c, 'div', 'small')); el.append(mini); } // (shown at a showdown)
    if (s.tag) el.append(text('span', 'tag', s.tag));
    if (s.bet) { const b = text('div', 'bet'); b.append(chipStack(s.bet)); el.append(b); }
    box.append(el);
  }
}

function drawCenter(v) {
  const box = $('center'), keys = new Map();
  box.replaceChildren();
  app.centerMoves = [];
  // Each card on the table has a place. New in its place: it's dealt in; same place, different card: it turns over.
  const key = (el, pos, c) => {
    const was = app.keys.get(pos);
    keys.set(pos, c);
    if (was !== c) el.classList.add(was?.startsWith('?') ? 'flip' : 'fresh'); // (was face down: it turns over where it is)
  };
  for (const item of v.center) {
    if (item.kind === 'trick') {
      const t = text('div', 'trick');
      item.cards.forEach((x, n) => {
        const el = cardEl(x.c), a = (angleOf(v, rel(v, x.seat)) * Math.PI) / 180;
        el.style.marginLeft = `calc(var(--tw) * ${(-0.5 + Math.cos(a) * 1.1).toFixed(3)})`;
        el.style.marginTop = `calc(var(--tw) * ${(-0.71 - Math.sin(a) * 0.98).toFixed(3)})`;
        el.style.zIndex = n;
        el.dataset.from = x.seat;
        if (item.winner === x.seat) el.classList.add('win');
        key(el, `t:${x.c}`, x.c);
        t.append(el);
      });
      box.append(t);
    } else if (item.kind === 'board') {
      const b = text('div', 'board');
      for (let n = 0; n < (item.slots ?? 5); n++) {
        const c = item.cards[n];
        if (!c) { b.append(text('div', 'slot')); continue; }
        const el = cardEl(c, 'div', item.win?.includes(c) ? 'win' : '');
        key(el, `b:${n}`, c);
        b.append(el);
      }
      if (item.note != null) box.append(text('div', 'dealnote', item.note)); else box.append(b); // (real cards: words, no places for cards)
      box.append(text('div', 'pot', item.pot));
    } else if (item.kind === 'rows') { // blackjack: the dealer's hand and each player's spot
      const spots = text('div', 'spots'), mine = text('div', 'yours'); // (your two hands after a split sit side by side)
      for (const r of item.rows) {
        const dealer = r.label === 'Dealer', spot = text('div', `spot${r.hl ? ' hl' : ''}${r.mine ? ' mine' : ''}${dealer ? ' dealer' : ''}`);
        spot.dataset.spot = dealer ? 'dealer' : r.seat;
        const cs = text('div', 'cs');
        cs.style.setProperty('--lap', Math.min(1, 2.6 / Math.max(1, r.cards.length - 1)).toFixed(2)); // (a long hand overlaps more)
        r.cards.forEach((c, j) => { const el = cardEl(c); key(el, `r:${r.label}:${j}`, c); cs.append(el); });
        if (!dealer && !r.mine && !r.cards.length) { const av = text('div', 'av', initials(r.label)); av.style.setProperty('--h', hue(r.label)); cs.append(av); } // (a face until the cards come)
        const bet = r.mine && !r.cards.length && !r.bet ? app.bjBet : r.bet;
        const lab = text('div', 'lab', dealer ? (r.cards.length ? 'Dealer' : '') : r.mine ? 'You' : r.label);
        if (r.note != null && r.note !== '') lab.append(text('small', '', String(r.note)));
        const ring = text('div', 'ring');
        if (bet) ring.append(chipStack(bet));
        spot.append(cs, lab);
        if (!dealer) spot.append(ring);
        (r.mine ? mine : spots).append(spot);
      }
      if (mine.children.length) spots.append(mine);
      box.append(spots);
    } else if (item.kind === 'piles') {
      const p = text('div', 'piles');
      item.piles.forEach((pile, idx) => {
        const b = document.createElement('button');
        b.className = `pile${pile.move ? ' go' : ''}`;
        b.dataset.pile = idx; // 0 the stock, 1 the discard pile
        b.disabled = !pile.move;
        if (pile.move) { b.dataset.mi = app.centerMoves.length; app.centerMoves.push(pile.move); }
        const face = pile.top ? cardEl(pile.top) : pile.back ? cardEl('??') : text('div', 'empty');
        if (pile.top) key(face, `p:${idx}`, pile.top);
        b.append(face, text('span', '', pile.label));
        p.append(b);
      });
      box.append(p);
    } else if (item.kind === 'melds') { // grouped by whoever laid them down
      const all = text('div', 'melds'), groups = new Map();
      for (const meld of item.melds) {
        const by = meld.by ?? -1;
        if (!groups.has(by)) {
          const g = text('div', 'meldgroup');
          g.append(text('span', '', by === v.me ? 'Yours' : by >= 0 ? v.seats[by].name : ''), text('div', 'row'));
          groups.set(by, g);
          all.append(g);
        }
        const b = document.createElement('button');
        b.className = 'meld';
        b.dataset.meld = meld.k;
        b.disabled = !meld.move;
        b.setAttribute('aria-label', `Meld ${meld.cards.map(cardName).join(' ')}`);
        for (const c of meld.cards) { const el = cardEl(c); el.dataset.from = by; key(el, `m:${c}`, c); b.append(el); } // (new ones fly in from whoever laid them)
        groups.get(by).lastChild.append(b);
      }
      box.append(all);
    }
  }
  app.keys = keys;
}

// Your hand, in the game's order or (Rummy, Kalooki) the order you arranged it in.
function handOrder(v) {
  const cs = v.hand.map(h => h.c);
  if (!v.sortable || !app.order) return cs;
  const kept = app.order.filter(c => cs.includes(c));
  return [...kept, ...cs.filter(c => !kept.includes(c))]; // (a card just drawn goes on the end)
}
function drawHand(v) {
  const box = $('hand'), info = Object.fromEntries(v.hand.map(h => [h.c, h])), old = new Set([...box.children].map(e => e.dataset.c));
  box.replaceChildren();
  box.classList.toggle('turn', !!v.mine && (v.handMode === 'play' || !!v.dim)); // (cards you can't use now show dimmed)
  for (const c of handOrder(v)) {
    const h = info[c], el = cardEl(c, 'button');
    if (app.sel.has(c)) el.classList.add('sel');
    if (!h.ok) el.classList.add('no');
    if (h.got) el.classList.add('got');
    if (h.win) el.classList.add('win');
    if (!old.has(c)) el.classList.add('fresh');
    el.disabled = v.handMode === 'none' || !CARD_RE.test(c);
    box.append(el);
  }
  markMelds(v);
}
// With one card picked in Rummy or Kalooki, the melds it can go on light up.
function markMelds(v) {
  const sel = [...app.sel];
  for (const b of document.querySelectorAll('.meld')) {
    const meld = v.center.find(i => i.kind === 'melds')?.melds.find(m => m.k === +b.dataset.meld);
    b.classList.toggle('fits', !!meld?.move && sel.length === 1 && !!GAMES[v.game].valid?.('layoff', sel, { ...v, center: [null, { melds: [meld] }] }));
  }
}

// The controls under the table: the game's buttons, or a panel for betting an amount, building a bet or bidding.
function drawControls(v) {
  const box = $('buttons');
  box.replaceChildren();
  box.classList.toggle('many', v.buttons.length > 5); // (real cards: who won, out of a full table)
  if (v.betting && !v.out) return drawTray(v, box);
  box.classList.toggle('even', v.layout === 'bj' && !GAMES[v.game].real);
  const raise = v.buttons.find(b => b.amount);
  if (app.panel === 'raise' && raise) return drawRaise(box, raise.amount);
  if (v.bidding) return drawBid(v, box);
  const sel = handOrder(v).filter(c => app.sel.has(c));
  v.buttons.forEach((b, n) => {
    const el = text('button', [b.primary && 'primary', b.num && 'num'].filter(Boolean).join(' '), b.label);
    el.dataset.bi = n;
    if (b.pick === 'valid') el.disabled = !GAMES[v.game].valid?.(b.move.t, sel, v);
    else if (b.pick != null) el.disabled = sel.length !== b.pick;
    box.append(el);
  });
  if (v.sortable && v.hand.length) { // (sorting is just for you: it never goes to the table)
    const s = text('button', 'num', app.sortRank ? 'By suit' : 'By rank');
    s.id = 'sortBtn';
    s.setAttribute('aria-label', app.sortRank ? 'Sort your cards by suit' : 'Sort your cards by rank');
    box.append(s);
  }
}
// Poker: Min, half pot, three-quarters, pot and all in; a slider with - and + for any amount; then one confirm.
function drawRaise(box, a) {
  app.raiseTo = clamp(app.raiseTo ?? a.min, a.min, a.max);
  const verb = a.raise ? 'Raise to' : 'Bet', p = text('div', 'panel raise');
  const presets = text('div', 'row presets');
  for (const [label, to] of [['Min', a.min], ['½ Pot', a.base + Math.round(a.pot / 2)], ['¾ Pot', a.base + Math.round(a.pot * 0.75)], ['Pot', a.base + a.pot], ['All in', a.max]]) {
    const b = text('button', '', label);
    b.dataset.to = clamp(to, a.min, a.max);
    presets.append(b);
  }
  const slide = text('div', 'row slide'), range = document.createElement('input');
  Object.assign(range, { type: 'range', min: a.min, max: a.max, step: 1, value: app.raiseTo });
  range.id = 'raiseRange';
  range.setAttribute('aria-label', 'Amount');
  const minus = text('button', '', '−'), plus = text('button', '', '+');
  minus.dataset.nudge = -a.step;
  plus.dataset.nudge = a.step;
  minus.setAttribute('aria-label', `Less, by ${a.step}`);
  plus.setAttribute('aria-label', `More, by ${a.step}`);
  slide.append(minus, range, plus);
  const go = text('div', 'row'), back = text('button', '', 'Back'), ok = text('button', 'primary', '');
  back.dataset.panel = 'close';
  ok.id = 'raiseGo';
  go.append(back, ok);
  p.append(presets, slide, go);
  box.append(p);
  raiseShow(verb, a);
}
function raiseShow(verb = app.view.buttons.find(b => b.amount)?.amount.raise ? 'Raise to' : 'Bet', a = app.view.buttons.find(b => b.amount)?.amount) {
  if (!a) return;
  const all = app.raiseTo >= a.max;
  $('raiseRange').value = app.raiseTo;
  $('raiseGo').textContent = all ? `All in ${a.max}` : `${verb} ${app.raiseTo}`;
}
// Blackjack: tap chips to build the bet (each one slides onto your spot), then Deal.
function drawTray(v, box) {
  const b = v.betting;
  app.bjBet = Math.min(app.bjBet ?? 0, b.chips);
  const p = text('div', 'panel tray'), chips = text('div', 'row');
  for (const [d, c] of CHIP_COLORS.slice(0, 4).reverse()) {
    if (d > b.chips) continue;
    const ch = text('button', 'pchip', String(d));
    ch.dataset.chip = d;
    ch.style.setProperty('--c', c);
    ch.setAttribute('aria-label', `Add ${d}`);
    chips.append(ch);
  }
  const row = text('div', 'row'), clear = text('button', '', 'Clear'), same = text('button', '', `Same bet ${b.last}`), deal = text('button', 'primary', `${b.verb ?? 'Deal'}${app.bjBet ? ` ${app.bjBet}` : ''}`);
  clear.dataset.tray = 'clear';
  same.dataset.tray = 'same';
  deal.dataset.tray = 'deal';
  clear.disabled = !app.bjBet;
  same.disabled = b.last < b.min || app.bjBet === b.last;
  deal.disabled = app.bjBet < b.min;
  row.append(clear, same, deal);
  p.append(chips, row);
  v.buttons.forEach((x, n) => { if (x.move.t !== 'skip' && x.move.t !== 'end') return; const el = text('button', '', x.label); el.dataset.bi = n; p.append(el); }); // (real cards: sit this hand out)
  box.append(p);
}
// Spades: - and + round one number (0 is Nil), then Bid.
function drawBid(v, box) {
  const p = text('div', 'panel'), row = text('div', 'row bidpick'), n = clamp(app.bidN ?? 1, 0, v.bidding.max);
  const minus = text('button', '', '−'), plus = text('button', '', '+'), go = text('button', 'primary', n ? `Bid ${n}` : 'Bid Nil');
  minus.dataset.bid = -1;
  plus.dataset.bid = 1;
  minus.setAttribute('aria-label', 'Bid one less');
  plus.setAttribute('aria-label', 'Bid one more');
  go.dataset.bidGo = n;
  row.append(minus, text('b', '', n ? String(n) : 'Nil'), plus);
  p.append(row, go);
  box.append(p);
  v.buttons.forEach((b, i) => { const el = text('button', '', b.label); el.dataset.bi = i; p.append(el); });
}

function drawSummary(v) {
  const sm = v.summary;
  $('summary').hidden = !sm || !$('ui').hidden;
  if (!sm) return;
  $('sumTitle').textContent = sm.title;
  const t = $('sumTable');
  t.replaceChildren();
  const head = document.createElement('tr');
  for (const h of ['', ...sm.head]) head.append(text('th', '', h));
  t.append(head);
  for (const r of sm.rows) {
    const tr = document.createElement('tr');
    if (r.seat === v.me) tr.className = 'me';
    tr.append(text('td', '', r.name ?? v.seats[r.seat].name));
    for (const c of r.cells) tr.append(text('td', '', String(c)));
    t.append(tr);
  }
  $('sumNote').textContent = sm.note ?? '';
  $('sumBtn').hidden = sm.ready;
  $('sumWait').hidden = !sm.ready;
}

// ---------- Sizes and places ----------
// 7+ players: no room round the rim. Nor with 5 or 6 where cards are laid down in the middle: they need the width.
const isPoker = v => ['holdem', 'draw'].includes(GAMES[v.game].base ?? v.game);
// Blackjack goes by hands, not players: a split is two.
const isCrowd = v => v.layout === 'bj' ? v.seats.length > 6 || v.center[0].rows.filter(r => r.seat != null && !r.mine).length > 4 : v.seats.length > 6 || (v.seats.length > 4 && v.center.some(i => i.kind === 'melds'));
function layout() {
  const v = app.view;
  if (!v || !onTable()) return;
  $('table').classList.toggle('nohand', v.layout === 'bj');
  $('handsBtn').hidden = !isPoker(v);
  layoutHand(v);
  const felt = $('felt'), FW = felt.clientWidth, FH = felt.clientHeight, center = $('center');
  const wide = FW > FH * 1.15, compact = FH < 300, crowd = isCrowd(v);
  felt.className = `${v.layout}${wide ? ' wide' : ''}${compact ? ' compact' : ''}${FW < 420 ? ' narrow' : ''}${crowd ? ' crowd' : ''}`;
  if (crowd) for (const el of $('seats').children) el.style.cssText = ''; // (the stylesheet lays them out)
  const kind = v.center[0]?.kind;
  let tw;
  if (v.layout === 'bj') {
    Object.assign(center.style, crowd ? { left: '3%', right: '3%', top: '4px', bottom: '4px' } : { left: '6%', right: '6%', top: '8px', bottom: '10%' });
    tw = fitSpots(Math.floor(clamp(Math.min(FW / (crowd ? 6.5 : 5), FH / (crowd ? 6 : 4)), 26, 72)), wide);
  } else if (crowd) { // the others in rows across the top, in turn order, and the cards under them
    felt.classList.add('roomy'); // big faces with the name under, if that leaves enough table for the cards
    if (FH - $('seats').offsetHeight < (kind === 'board' ? 130 : Math.max(210, FH * 0.5))) felt.classList.remove('roomy');
    let top = $('seats').offsetHeight + 6;
    if (kind === 'board' && FH - top < (compact ? 44 : 76)) { felt.classList.add('tight'); top = $('seats').offsetHeight + 4; } // (betting on a small screen: the others shrink to initials and chips)
    const tight = felt.classList.contains('tight'), cW = FW - 12, cH = FH - top - 6;
    Object.assign(center.style, { left: '6px', right: '6px', top: `${top}px`, bottom: '6px' });
    tw = clamp(kind === 'board' ? Math.min((cW - (compact || tight ? 110 : 24)) / 5.3, (cH - (compact || tight ? 4 : 30)) / 1.45) : Math.min(FW / 7.2, cH / 3.2), tight ? 20 : 26, 76);
  } else {
    const els = [...$('seats').children], sw = compact ? 70 : FW < 420 ? 78 : 92;
    let top = 8, left = 8, right = 8, bottom = 8;
    for (const el of els) {
      el.style.width = compact ? 'auto' : `${sw}px`;
      if (!el.offsetHeight) continue; // (yours, hidden on a short table)
      const r = rel(v, +el.dataset.seat), a = (angleOf(v, r) * Math.PI) / 180, sh = el.offsetHeight, w = el.offsetWidth;
      const side = compact && FW < 420 && Math.abs(Math.cos(a)) > 0.6; // (a small screen: right out to the side, and lower, clear of whoever is at the top)
      const x = FW / 2 + (FW / 2 - w / 2 - (compact ? 8 : -4)) * (side ? Math.sign(Math.cos(a)) : Math.cos(a)), y = FH / 2 - (FH / 2 - sh / 2 + (compact ? -4 : 6)) * Math.sin(a) * (side ? 0.5 : 1);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      // The middle of the table: between the players at the sides (unless it's poker's board, which needs the width
      // and goes below everyone), below the ones at the top, above you.
      if (r === 0) bottom = Math.max(bottom, FH - (y - sh / 2) + 20); // (and your speech tag above you)
      else if (Math.abs(Math.cos(a)) > 0.9 && kind !== 'board') { if (x < FW / 2) left = Math.max(left, x + w / 2 + 4); else right = Math.max(right, FW - (x - w / 2) + 4); }
      else top = Math.max(top, y + sh / 2 + (kind === 'board' ? 22 : 4)); // (room for a bet under a player)
    }
    Object.assign(center.style, { left: `${left}px`, right: `${right}px`, top: `${top}px`, bottom: `${bottom}px` });
    const cW = FW - left - right, cH = FH - top - bottom;
    if (kind === 'trick') tw = compact ? Math.min(cW / 5, (cH - 4) / 1.45) : Math.min(cW / 3.5, cH / 3.6);
    else if (kind === 'board') tw = compact ? Math.min((cW - 110) / 5.3, (cH - 4) / 1.45) : Math.min((cW - 24) / 5.3, (cH - 30) / 1.45);
    else tw = Math.min(FW / 7.2, cH / 3.2); // piles and melds
    tw = clamp(tw, 28, 76);
  }
  document.documentElement.style.setProperty('--tw', `${Math.floor(tw)}px`);
}
// Blackjack: the biggest cards that keep every hand on the felt. If they'd be small, it tries the
// labels beside the cards, and on a wide, short table your hands beside the dealer's, and keeps whatever is biggest.
function fitSpots(max, wide) {
  const spots = document.querySelector('#center .spots'), center = $('center'), set = tw => document.documentElement.style.setProperty('--tw', `${tw}px`);
  const fits = () => spots.scrollHeight <= center.clientHeight + 1 && [...spots.querySelectorAll('.yours')].every(e => e.scrollWidth <= e.clientWidth + 1) && [...spots.children].every(e => e.offsetLeft >= -1 && e.offsetLeft + e.offsetWidth <= center.clientWidth + 1);
  let best = 0, look = '';
  for (const cls of ['', 'beside under', 'beside', ...(wide ? ['beside under line', 'beside line'] : [])]) {
    spots.className = `spots ${cls}`;
    let tw = max;
    for (; tw > best; tw -= 2) { set(tw); if (fits()) break; }
    if (tw > best) { best = tw; look = cls; }
    if (best >= Math.min(max, 40)) break; // big enough
  }
  spots.className = `spots ${look}`;
  return best || 18;
}
// The fan: one overlapping row that curves a little (two rows when a long hand would get too tight on a tall screen).
function layoutHand(v) {
  const box = $('hand'), cards = [...box.children], n = cards.length, W = box.clientWidth, short = innerHeight < 560;
  const cw = Math.round(clamp(Math.min(innerHeight * (short ? 0.15 : 0.115), W / 4.4), 44, 84)), ch = cw * 1.42;
  const spread = m => Math.min(cw * (m <= 4 ? 0.9 : 0.64), (W - (isPoker(v) ? 96 : 0) - cw - 16 - (m > 4 ? ch * 0.2 : 0)) / Math.max(1, m - 1)); // (room for the tilted ends)
  let rows = 1, per = n, step = spread(n);
  if (n > 1 && step < cw * 0.34 && !short) { rows = 2; per = Math.ceil(n / 2); step = spread(per); }
  const gap = ch * 0.5, maxDip = 9;
  box.style.height = v.layout === 'bj' ? '0' : `${Math.round(18 + ch + (rows - 1) * gap + maxDip + 6)}px`;
  document.documentElement.style.setProperty('--cw', `${cw}px`);
  cards.forEach((el, k) => {
    const row = k >= per ? 1 : 0, m = row ? n - per : Math.min(n, per), off = (row ? k - per : k) - (m - 1) / 2;
    const fan = m > 4 ? Math.min(1.6, 11 / m) : 0, dip = (off * off * maxDip) / Math.max(1, ((m - 1) / 2) ** 2);
    el.style.left = `${Math.round(W / 2 + off * step - cw / 2)}px`;
    el.style.top = `${16 + row * gap}px`;
    el.style.zIndex = row * 100 + k;
    el.style.transform = `translateY(${dip + (el.classList.contains('sel') ? -18 : 0)}px) rotate(${(off * fan).toFixed(2)}deg)`;
  });
}
addEventListener('resize', layout);

// ---------- Motion ----------
function snapshot() {
  const out = { hand: {}, seats: {}, trick: [], bets: {}, pot: document.querySelector('#center .pot:not(:empty)')?.getBoundingClientRect() };
  for (const el of document.querySelectorAll('#hand .card')) out.hand[el.dataset.c] = el.getBoundingClientRect();
  for (const el of document.querySelectorAll('#seats .seat')) {
    out.seats[el.dataset.seat] = el.querySelector('.av').getBoundingClientRect();
    const b = el.querySelector('.bet');
    if (b) out.bets[el.dataset.seat] = b.getBoundingClientRect();
  }
  for (const el of document.querySelectorAll('.trick .card')) out.trick.push({ c: el.dataset.c, rect: el.getBoundingClientRect() });
  return out;
}
const seatRect = k => document.querySelector(`#seats [data-seat="${k}"] .av`)?.getBoundingClientRect() ?? document.querySelector(`[data-spot="${k}"]`)?.getBoundingClientRect();
const deckPoint = () => { const r = $('felt').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.42 }; };
function flyFrom(el, from, ms = 260) {
  if (!from) return;
  const to = centerOf(el.getBoundingClientRect()), f = from.width == null ? from : centerOf(from); // (a point, or a box)
  el.animate([{ transform: `translate(${f.x - to.x}px, ${f.y - to.y}px) scale(.6)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: T_(ms), easing: 'cubic-bezier(.2,.8,.3,1)' });
}
// A face-down card flying from one point to another (the deal), then gone.
function flyBack(from, to, delay) {
  const el = cardEl('??'), w = 30;
  Object.assign(el.style, { left: `${from.x - w / 2}px`, top: `${from.y - w * 0.71}px`, width: `${w}px`, height: `${w * 1.42}px` });
  el.style.setProperty('--w', `${w}px`);
  $('fx').append(el);
  el.animate([{ transform: 'scale(.7) rotate(-20deg)', opacity: 0.9 }, { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px) rotate(8deg)`, opacity: 1 }], { duration: T_(300), delay: T_(delay), fill: 'backwards', easing: 'ease-out' }).onfinish = () => el.remove();
}
// Chips sliding along a slight arc, from one place to another.
function flyChips(from, to, n = 4, color = '#d8283c') {
  if (!from || !to || calm()) return;
  const f = centerOf(from), t = centerOf(to);
  for (let k = 0; k < n; k++) {
    const el = text('div', 'chip fly');
    el.style.setProperty('--c', CHIP_COLORS[k % 4][1] ?? color);
    Object.assign(el.style, { left: `${f.x - 9}px`, top: `${f.y - 9}px` });
    document.body.append(el);
    const mx = (t.x - f.x) / 2, my = (t.y - f.y) / 2 - 30;
    el.animate([{ transform: 'none' }, { transform: `translate(${mx}px, ${my}px)`, offset: 0.5 }, { transform: `translate(${t.x - f.x}px, ${t.y - f.y}px)`, opacity: 0.85 }], { duration: T_(420), delay: T_(k * 55), fill: 'backwards', easing: 'ease-in-out' }).onfinish = () => el.remove();
  }
  setTimeout(sfx.chip, T_(300));
}
function dealAnim(v) {
  const from = deckPoint(), n = v.seats.length;
  let d = 0;
  for (let round = 0; round < 3; round++) for (let r = 1; r <= n; r++) { // (round the table, starting on your left, you last)
    const k = (v.me + r) % n, s = v.seats[k];
    if (r === n ? v.hand.length <= round : !(s.cards > round || (Array.isArray(s.cards) && s.cards.length > round))) continue;
    const to = r === n ? centerOf($('hand').getBoundingClientRect()) : seatRect(k) && centerOf(seatRect(k));
    if (to) flyBack(from, to, (d++) * 45);
  }
  if (d) sfx.deal();
  return d * 45;
}
function animate(prev, v, before, fresh) {
  if (calm()) return;
  const dealt = (fresh || v.deal !== prev?.deal) && v.deal > 0 && v.layout !== 'bj';
  const wait = dealt ? dealAnim(v) : 0;
  const deck = deckPoint();
  let played = false, k = 0;
  for (const el of document.querySelectorAll('#center .fresh, #center .flip')) {
    played = true;
    const seat = el.dataset.from;
    if (seat != null) flyFrom(el, +seat === v.me ? (app.dropRect?.c === el.dataset.c ? app.dropRect.r : before.hand[el.dataset.c]) : before.seats[seat]);
    else if (el.classList.contains('flip')) el.animate([{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: T_(280), easing: 'ease-out' });
    else { // dealt face up: from the deck, turning over as it lands
      const to = centerOf(el.getBoundingClientRect());
      el.animate([{ transform: `translate(${deck.x - to.x}px, ${deck.y - to.y}px) rotateY(90deg) scale(.6)` }, { transform: 'none' }], { duration: T_(340), delay: T_(Math.min(k++, 6) * 110), fill: 'backwards', easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }
  app.dropRect = null;
  const prevTrick = prev?.center.find(i => i.kind === 'trick');
  if (prevTrick?.winner != null && !v.center.find(i => i.kind === 'trick')?.cards.length && !fresh) { // the trick was taken
    const target = centerOf(seatRect(prevTrick.winner) ?? $('hand').getBoundingClientRect());
    for (const t of before.trick) {
      const el = cardEl(t.c), c = centerOf(t.rect);
      Object.assign(el.style, { left: `${t.rect.left}px`, top: `${t.rect.top}px`, width: `${t.rect.width}px`, height: `${t.rect.height}px` });
      $('fx').append(el);
      el.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${target.x - c.x}px, ${target.y - c.y}px) scale(.3)`, opacity: 0 }], { duration: T_(380), easing: 'ease-in' }).onfinish = () => el.remove();
    }
    sfx.sweep();
  }
  // Your hand: dealt in from the deck, or a drawn card flying in from the stock.
  const hand = [...document.querySelectorAll('#hand .fresh')], stock = document.querySelector('.pile[data-pile="0"]')?.getBoundingClientRect();
  if (dealt || hand.length > 2) hand.forEach((el, j) => {
    const to = centerOf(el.getBoundingClientRect());
    el.animate([{ translate: `${deck.x - to.x}px ${deck.y - to.y}px`, scale: 0.5, opacity: 0 }, { translate: '0 0', scale: 1, opacity: 1 }], { duration: T_(320), delay: T_(wait + j * 35), fill: 'backwards', easing: 'ease-out' });
  });
  else hand.forEach(el => { const to = centerOf(el.getBoundingClientRect()), f = stock ? centerOf(stock) : deck; el.animate([{ translate: `${f.x - to.x}px ${f.y - to.y}px`, opacity: 0.5 }, { translate: '0 0', opacity: 1 }], { duration: T_(300), easing: 'ease-out' }); });
  if (played && !dealt) sfx.card();
  if (!prev || fresh) return;
  // Chips: a bet slides out in front of the player; at the end of a betting round the bets slide into the pot; the
  // pot slides to whoever wins it.
  const pot = document.querySelector('#center .pot:not(:empty)')?.getBoundingClientRect();
  v.seats.forEach((s, i) => {
    const was = prev.seats[i];
    if ((s.bet ?? 0) > (was?.bet ?? 0)) flyChips(seatRect(i), document.querySelector(`#seats [data-seat="${i}"] .bet`)?.getBoundingClientRect(), 3);
    if (/^Wins/.test(s.tag ?? '') && !/^Wins/.test(was?.tag ?? '')) flyChips(pot ?? before.pot, seatRect(i), 7);
  });
  if (prev.seats.some(s => s.bet) && v.seats.every(s => !s.bet) && v.deal === prev.deal) for (const [i, r] of Object.entries(before.bets)) flyChips(r, pot ?? before.pot, 3);
  // Blackjack: winnings come from the dealer; a lost bet goes to the dealer.
  const mine = v.center.find(i => i.kind === 'rows')?.rows.find(r => r.mine), mineBefore = prev.center.find(i => i.kind === 'rows')?.rows.find(r => r.mine);
  if (mine && mine.net != null && mineBefore?.net == null) {
    const dealer = document.querySelector('[data-spot="dealer"]')?.getBoundingClientRect(), spot = document.querySelector('.spot.mine .ring')?.getBoundingClientRect();
    if (mine.net > 0) flyChips(dealer, spot, 6); else if (mine.net < 0) flyChips(spot, dealer, 4);
  }
}

// ---------- Call-outs, reactions and confetti ----------
function playFx(v) {
  const news = v.fx.filter(e => e.id > (app.fxSeen ?? 0));
  if (!news.length) return;
  app.fxSeen = Math.max(...news.map(e => e.id));
  news.forEach((e, k) => setTimeout(() => { if (app.view?.gid === v.gid) (e.k === 'react' ? bubble(e) : callout(e)); }, T_(k * 500)));
}
// A banner: a big one across the middle of the table (with a shake and a fanfare), a small one by the player.
function callout(e) {
  const el = text('div', `callout${e.big ? ' big' : ''} k-${e.k}`, e.text), felt = $('felt').getBoundingClientRect();
  const at = e.big || e.seat == null ? { x: felt.left + felt.width / 2, y: felt.top + felt.height * 0.45 } : (() => { const r = seatRect(e.seat); return !r ? centerOf(felt) : { x: r.left + r.width / 2, y: r.top < felt.top + 60 ? r.bottom + 46 : r.top - 14 }; })();
  Object.assign(el.style, { left: `${clamp(at.x, 90, innerWidth - 90)}px`, top: `${at.y}px` });
  document.body.append(el);
  const ms = T_(e.big ? 1700 : 1300);
  el.animate([{ transform: 'translate(-50%, -50%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1.18)', opacity: 1, offset: 0.18 }, { transform: 'translate(-50%, -50%) scale(1)', offset: 0.3 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.82 }, { transform: 'translate(-50%, -70%) scale(1)', opacity: 0 }], { duration: ms, easing: 'ease-out' }).onfinish = () => el.remove();
  if (e.k === 'hang') { burn(at); sfx.hang(); } else if (e.big) sfx.big(); else sfx.say();
  if (e.big && !calm()) $('felt').animate([{ translate: '0 0' }, { translate: '0 5px' }, { translate: '0 -3px' }, { translate: '0 2px' }, { translate: '0 0' }], { duration: 280 });
}
// Hang Jack: the jack burns. Flames rise round the banner.
function burn(at) {
  if (calm()) return;
  for (let k = 0; k < 14; k++) {
    const f = text('div', 'flame'), x = at.x + (Math.random() - 0.5) * 220, y = at.y + 20 + Math.random() * 20;
    Object.assign(f.style, { left: `${x}px`, top: `${y}px` });
    document.body.append(f);
    f.animate([{ transform: 'translate(-50%, 0) scale(.4)', opacity: 0 }, { transform: 'translate(-50%, -30px) scale(1)', opacity: 1, offset: 0.3 }, { transform: `translate(-50%, -${70 + Math.random() * 50}px) scale(.3)`, opacity: 0 }], { duration: T_(900 + Math.random() * 500), delay: T_(k * 40), fill: 'backwards', easing: 'ease-out' }).onfinish = () => f.remove();
  }
}
function bubble(e) {
  const r = seatRect(e.seat) ?? (e.seat === app.view?.me ? $('hand').getBoundingClientRect() : null), say = REACTIONS[e.r];
  if (!r || !say) return;
  const el = text('div', `bubble${say.length <= 2 ? ' emoji' : ''}`, say);
  Object.assign(el.style, { left: `${clamp(r.left + r.width / 2, 70, innerWidth - 70)}px`, top: `${r.top - 6}px` });
  document.body.append(el);
  el.animate([{ opacity: 0, translate: '0 8px', scale: 0.6 }, { opacity: 1, translate: '0 0', scale: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { opacity: 0, translate: '0 -10px' }], { duration: T_(2600), easing: 'ease-out' }).onfinish = () => el.remove();
  sfx.pop();
}
function confetti() {
  if (calm()) return;
  const colors = ['#b8ec4a', '#ffd84a', '#ff5a7a', '#4ac0ff', '#ffffff', '#ff9a3a'];
  for (let k = 0; k < 70; k++) {
    const c = text('div', 'confetti');
    Object.assign(c.style, { left: `${Math.random() * 100}vw`, background: colors[k % colors.length] });
    document.body.append(c);
    const fall = innerHeight + 40, drift = (Math.random() - 0.5) * 160;
    c.animate([{ transform: 'translate(0, 0) rotate(0deg)' }, { transform: `translate(${drift}px, ${fall}px) rotate(${360 + Math.random() * 720}deg)` }], { duration: 1800 + Math.random() * 1400, delay: Math.random() * 500, fill: 'backwards', easing: 'cubic-bezier(.25,.5,.5,1)' }).onfinish = () => c.remove();
  }
}

// ---------- Input on the table ----------
function sendReact(r) {
  $('reacts').hidden = true;
  if (app.mode === 'guest') app.room.move({ t: 'react', r });
  else app.T?.react(0, r);
}
$('reacts').replaceChildren(...REACTIONS.map((r, i) => { const b = text('button', r.length > 2 ? 'ph' : '', r); b.dataset.react = i; return b; }));
$('reactBtn').addEventListener('click', e => { e.stopPropagation(); $('reacts').hidden = !$('reacts').hidden; });
$('reacts').addEventListener('click', e => { const b = e.target.closest('[data-react]'); if (b) { e.stopPropagation(); sendReact(+b.dataset.react); } });
$('table').addEventListener('click', e => {
  const v = app.view;
  if (!v || !$('ui').hidden) return;
  if (!e.target.closest('#reacts, #reactBtn')) $('reacts').hidden = true;
  if (e.target.closest('#pauseBtn')) return e.detail === 0 && pause(); // (the keyboard; a finger pauses on pointerdown, below)
  if (e.target.closest('#sortBtn')) { app.sortRank = !app.sortRank; const cs = v.hand.map(h => h.c); app.order = app.sortRank ? byRank(cs, true) : sortCards(cs, true); return render(v); }
  const card = e.target.closest('#hand .card');
  if (card) {
    if (app.dragged) { app.dragged = false; return; } // (the click a drag leaves behind)
    const c = card.dataset.c, h = v.hand.find(x => x.c === c);
    if (v.handMode === 'play') {
      if ((app.sel.has(c) || settings.oneTap) && v.mine && h?.ok) { app.sel.clear(); store.set('lime-taught', true); return send({ t: 'play', c }); }
      if (v.mine && !h?.ok) { sfx.no(); card.animate([{ translate: '-5px 0' }, { translate: '5px 0' }, { translate: '0 0' }], { duration: 160 }); return; }
      app.sel.clear();
      app.sel.add(c);
    } else if (v.handMode === 'pick') { if (app.sel.has(c)) app.sel.delete(c); else app.sel.add(c); }
    return render(v);
  }
  const b = e.target.closest('#buttons button');
  if (b) return controlTap(v, b);
  const pile = e.target.closest('.pile[data-mi]');
  if (pile) return send(app.centerMoves[+pile.dataset.mi]);
  const meld = e.target.closest('.meld');
  if (meld && !meld.disabled) {
    if (app.sel.size !== 1) { $('status').textContent = 'Pick one card to put on that meld'; return; }
    const c = [...app.sel][0];
    app.sel.clear();
    return send({ t: 'layoff', c, m: +meld.dataset.meld });
  }
});
function controlTap(v, b) {
  const d = b.dataset;
  if (d.bi != null) {
    const btn = v.buttons[+d.bi];
    if (!btn) return;
    if (btn.amount) { app.panel = 'raise'; app.raiseTo = btn.amount.min; return render(v); } // open the betting panel
    const move = { ...btn.move };
    if (btn.pick != null) { const cs = handOrder(v).filter(c => app.sel.has(c)); move.cs = cs; move.c = cs[0]; app.sel.clear(); }
    return send(move);
  }
  const a = v.buttons.find(x => x.amount)?.amount;
  if (d.to != null && a) { app.raiseTo = +d.to; return raiseShow(); }
  if (d.nudge != null && a) { app.raiseTo = clamp(app.raiseTo + +d.nudge, a.min, a.max); return raiseShow(); }
  if (d.panel === 'close') { app.panel = null; return render(v); }
  if (b.id === 'raiseGo' && a) { app.panel = null; return send({ t: 'raise', to: app.raiseTo }); }
  if (d.chip != null) { // a chip slides onto your spot
    app.bjBet = Math.min(v.betting.chips, (app.bjBet ?? 0) + +d.chip);
    flyChips(b.getBoundingClientRect(), document.querySelector('.spot.mine .ring')?.getBoundingClientRect() ?? $('felt').getBoundingClientRect(), 1);
    return render(v);
  }
  if (d.tray === 'clear') { app.bjBet = 0; return render(v); }
  if (d.tray === 'same') { app.bjBet = v.betting.last; return render(v); }
  if (d.tray === 'deal' && app.bjBet >= v.betting.min) { const n = app.bjBet; app.bjBet = 0; return send({ t: 'bet', n }); }
  if (d.bid != null) { app.bidN = clamp((app.bidN ?? 1) + +d.bid, 0, v.bidding.max); return render(v); }
  if (d.bidGo != null) return send({ t: 'bid', n: +d.bidGo });
}
// Pause acts as soon as the finger lands: a phone sends no click for a second finger, and can drop one after a drag.
$('pauseBtn').addEventListener('pointerdown', e => { e.preventDefault(); pause(); });
window.addEventListener('arcade-suggest', () => { if (app.mode === 'solo') pause(); }); // the feedback flag (js/arcade.js)
$('table').addEventListener('input', e => {
  if (e.target.id !== 'raiseRange') return;
  app.raiseTo = +e.target.value;
  raiseShow();
});
$('sumBtn').addEventListener('click', () => { $('sumBtn').hidden = true; send({ t: 'ready' }); });

// Dragging a card: up onto the table plays it; onto the discard pile throws it; onto a meld tacks it on; along your
// hand (Rummy, Kalooki) moves it. A tap without movement still works as before.
let drag = null;
$('hand').addEventListener('pointerdown', e => {
  app.dragged = false;
  const el = e.target.closest('.card');
  if (!el || el.disabled || !app.view || !$('ui').hidden || drag) return;
  drag = { el, c: el.dataset.c, x0: e.clientX, y0: e.clientY, id: e.pointerId };
});
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.ghost) {
    if (Math.hypot(dx, dy) < 10) return;
    const r = drag.el.getBoundingClientRect(), g = cardEl(drag.c, 'div', 'ghost');
    Object.assign(g.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    g.style.setProperty('--w', `${r.width}px`);
    $('fx').append(g);
    drag.ghost = g;
    drag.el.style.visibility = 'hidden';
  }
  drag.ghost.style.transform = `translate(${dx}px, ${dy}px) rotate(${clamp(dx / 25, -12, 12)}deg) scale(1.08)`;
});
addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) { const d = drag; drag = null; if (d.ghost) { app.dragged = true; drop(d, e); } } });
addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) { const d = drag; drag = null; if (d.ghost) springBack(d); } });
function springBack(d) {
  d.ghost.animate([{ transform: d.ghost.style.transform }, { transform: 'none' }], { duration: T_(180), easing: 'ease-out' }).onfinish = () => { d.ghost.remove(); d.el.style.visibility = ''; };
}
function drop(d, e) {
  const v = app.view, under = document.elementsFromPoint(e.clientX, e.clientY), handTop = $('hand').getBoundingClientRect().top;
  const done = move => { app.dropRect = { c: d.c, r: d.ghost.getBoundingClientRect() }; d.ghost.remove(); d.el.style.visibility = ''; app.sel.clear(); send(move); };
  if (v.handMode === 'play') {
    const h = v.hand.find(x => x.c === d.c);
    if (e.clientY < handTop - 16 && v.mine && h?.ok) { store.set('lime-taught', true); return done({ t: 'play', c: d.c }); }
  } else if (v.handMode === 'pick') {
    const G = GAMES[v.game], meld = under.find(x => x.classList?.contains('meld')), pile = under.find(x => x.classList?.contains('pile'));
    const canMeld = meld && !meld.disabled && G.valid?.('layoff', [d.c], { ...v, center: [null, { melds: [v.center[1].melds.find(m => m.k === +meld.dataset.meld)] }] });
    if (canMeld) return done({ t: 'layoff', c: d.c, m: +meld.dataset.meld });
    if (pile?.dataset.pile === '1' && v.mine && v.buttons.some(b => b.move.t === 'discard') && G.valid?.('discard', [d.c], v)) return done({ t: 'discard', c: d.c });
    if (v.sortable && e.clientY > handTop - 30) { // move it along your hand
      const order = handOrder(v).filter(c => c !== d.c), xs = [...$('hand').children].filter(el => el.dataset.c !== d.c).map(el => centerOf(el.getBoundingClientRect()).x);
      const at = xs.findIndex(x => x > e.clientX);
      order.splice(at < 0 ? order.length : at, 0, d.c);
      app.order = order;
      d.ghost.remove();
      d.el.style.visibility = '';
      return render(v);
    }
  }
  springBack(d);
}
