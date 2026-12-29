// Checks that nothing at the table collides: every card, label and chip stays on the felt, the buttons stay on the
// screen and clear of everything. Blackjack is tried with splits and long hands; the other games are played by the
// computer and looked at as they go. Run: node tools/layout-test.js [blackjack | games | all] [360x640,320x568]
const { chromium } = require('playwright');
const { serve } = require('./server');
const path = require('path');
const out = path.resolve(__dirname, '..', 'playtest-output');
require('fs').mkdirSync(out, { recursive: true });
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${detail ?? ''}`); if (!ok) failed++; };
const SIZES = [[320, 568], [360, 560], [360, 640], [390, 844], [844, 390], [640, 330], [1280, 800]];

// Runs in the page: what's wrong with the table as it stands.
function problems() {
  const bad = [], $ = id => document.getElementById(id), box = el => el.getBoundingClientRect(), vis = el => { const r = box(el); return r.width > 0 && r.height > 0; };
  const cut = (a, b, by = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
  const felt = box($('felt')), name = el => `${el.className || el.id}${el.dataset?.c ? ` ${el.dataset.c}` : ''} ${el.textContent.trim().slice(0, 14)}`;
  const inner = [...document.querySelectorAll('#center .card, #center .lab, #center .ring, #center .pot')].filter(vis);
  const scroller = el => el.closest('.melds') || (el.closest('.crowd .spots') && !el.closest('.mine')); // (these may scroll)
  for (const el of inner) { const r = box(el); if (!scroller(el) && (r.top < felt.top - 2 || r.bottom > felt.bottom + 2 || r.left < felt.left - 2 || r.right > felt.right + 2)) bad.push(`off the felt: ${name(el)}`); }
  const buttons = [...document.querySelectorAll('#buttons button')].filter(vis);
  for (const b of buttons) {
    const r = box(b);
    if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`button off the screen: ${name(b)}`);
    if (b.scrollWidth > b.clientWidth + 1) bad.push(`button text cut off: ${name(b)}`);
    if (r.height < 40) bad.push(`button too small: ${name(b)}`);
    for (const c of buttons) if (c !== b && cut(r, box(c))) bad.push(`buttons overlap: ${name(b)} / ${name(c)}`);
    for (const el of [...inner, $('status'), $('handNote'), ...document.querySelectorAll('#seats .seat, #hand .card')]) if (vis(el) && el.textContent.trim() && !scroller(el) && cut(r, box(el))) bad.push(`button under: ${name(b)} / ${name(el)}`);
  }
  const ib = $('handsBtn'); // poker's hands button
  if (vis(ib)) for (const el of [...buttons, ...document.querySelectorAll('#hand .card'), $('status')]) if (cut(box(ib), box(el), 5)) bad.push(`hands button over: ${name(el)}`);
  if (felt.height < 90) bad.push(`felt squashed to ${Math.round(felt.height)}px`);
  const seats = [...document.querySelectorAll('#seats .seat')].filter(vis), parts = el => [...el.querySelectorAll('.av, .nm, .sc')].filter(vis).map(box);
  seats.forEach((a, i) => seats.slice(i + 1).forEach(b => { if (parts(a).some(x => parts(b).some(y => cut(x, y, 3)))) bad.push(`players overlap: ${name(a)} / ${name(b)}`); }));
  const spots = [...document.querySelectorAll('.spot')];
  spots.forEach((a, i) => spots.slice(i + 1).forEach(b => {
    for (const x of a.querySelectorAll('.card, .lab')) for (const y of b.querySelectorAll('.card, .lab')) if (cut(box(x), box(y), 3)) bad.push(`hands overlap: ${name(x)} / ${name(y)}`);
  }));
  const sp = document.querySelector('.crowd .spots');
  if (sp) for (const el of document.querySelectorAll('.spot.mine .card, .spot.mine .lab, .spot.dealer .card')) if (box(el).bottom > box(sp).bottom + 2 || box(el).top < box(sp).top - 2) bad.push(`scrolled out of view: ${name(el)}`);
  for (const c of document.querySelectorAll('.spot.mine .card')) if (box(c).width < 20) bad.push(`your cards are tiny: ${Math.round(box(c).width)}px`);
  return [...new Set(bad)].slice(0, 5);
}
async function open(browser, url, [w, h]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 1000 })).newPage();
  page.on('pageerror', e => check(`${w}x${h} no page errors`, false, e.message));
  await page.addInitScript(() => { window.limeSpeed = 0.03; localStorage.setItem('lime-sound', 'false'); });
  await page.route(/supabase\.co/, r => r.abort());
  await page.goto(`${url}/index.html`);
  await page.waitForFunction(() => !!window.lime);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return page;
}
const start = (page, game, n) => page.evaluate(({ game, n }) => {
  app.game = game; app.counts[game] = n; app.length = 'short';
  startSolo();
  app.T.stop();
}, { game, n });

const H = (cards, o = {}) => ({ cards: cards.split(' '), bet: 100, ...o });
const TABLES = { // your hands, and what the hand's up to
  'one hand': [[H('QS JS')], 0],
  'a pair to split (4 buttons)': [[H('8S 8D')], 0],
  'a six-card hand': [[H('2S 3D 2C 4H 3S 5D')], 0],
  'split, first hand': [[H('QS JS', { split: true }), H('QC 5C', { split: true })], 0],
  'split, second hand': [[H('QS JS', { split: true, done: true }), H('QC 5C', { split: true })], 1],
  'split, long hands': [[H('2S 3D 2C 4H 3S 5D', { split: true, done: true }), H('2H 4S 3C 2D 5S 3H', { split: true })], 1],
  'split, results': [[H('QS JS', { split: true, done: true, net: 100, result: 'Win +100' }), H('QC 5C 9D', { split: true, done: true, net: -100, result: 'Bust' })], 0, 'result'],
};
async function blackjack(browser, url, size) {
  const page = await open(browser, url, size);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 10]) for (const crowdSplit of n > 1 ? [false, true] : [false]) { // (crowdSplit: in a room, everyone has split)
    await start(page, 'blackjack', 1);
    for (const [what, [hands, cur, phase]] of Object.entries(TABLES)) {
      await page.evaluate(({ n, hands, cur, phase, crowdSplit }) => {
        app.mode = crowdSplit ? 'host' : 'solo'; app.code = 'ABCD';
        const names = ['You', 'Anansi', 'Mama Glo', 'Papa Bois', 'Tan Tan', 'Saga Boy', 'Bookman', 'Sugar', 'Lagahoo', 'Midnight'].slice(0, n);
        app.seats = names.map((name, i) => ({ name, kind: i ? 'bot' : 'me' }));
        app.T = createTable('blackjack', app.seats, { length: 'short' }, () => {});
        app.T.gid = `t${Math.random()}`;
        app.T.stop();
        const s = app.T.state, other = i => (i === 1 || crowdSplit ? [{ cards: ['8H', '3D', '9C'], bet: 50, split: true }, { cards: ['8C', 'TD'], bet: 50, split: true }] : [{ cards: ['TH', '7D', '2C'].slice(0, 2 + (i % 2)), bet: 25 }]);
        Object.assign(s, { phase: phase ?? 'play', turn: phase ? null : 0, cur, dealer: phase ? ['9H', '4C', '6D'] : ['9H', '4C'], hole: !phase, round: 6 });
        s.chips.fill(1150);
        s.bets = names.map(() => 100);
        s.hands = names.map((_, i) => (i ? other(i).map(h => (phase ? { ...h, net: 25, result: 'Win +25' } : h)) : hands));
        render(app.T.view(0));
      }, { n, hands, cur, phase, crowdSplit });
      await page.waitForTimeout(30);
      const bad = await page.evaluate(problems);
      if (process.env.SHOTS || bad.length || (size[0] <= 360 && n === 1)) await page.screenshot({ path: path.join(out, `layout-bj-${size.join('x')}-${n}${crowdSplit ? 'all' : ''}-${what.replace(/\W+/g, '-')}.png`) });
      check(`blackjack ${size.join('x')}, ${n} at the table${crowdSplit ? ', all split' : ''}, ${what}`, !bad.length, bad.join(' | '));
    }
  }
  await page.context().close();
}
// Poker's hands button: ten real hands in the right order, yours marked, and the game waits for you.
async function hands(browser, url, size) {
  const page = await open(browser, url, size), tag = `hands button ${size.join('x')}`;
  await start(page, 'draw', 4);
  await page.evaluate(() => { const s = app.T.state; s.phase = 'bet'; s.turn = 0; s.hole[0] = ['KH', 'KD', '9S', '6C', '2D']; app.T.paused = false; render(app.T.view(0)); });
  await page.click('#handsBtn');
  const r = await page.evaluate(() => {
    const li = [...document.querySelectorAll('#handsList li')], last = document.querySelector('#hands .primary').getBoundingClientRect(), box = document.getElementById('hands');
    const real = li.map(x => bestHand([...x.querySelectorAll('.card')].map(c => c.dataset.c)));
    return {
      right: li.length === 10 && li.every((x, i) => (i ? x.querySelector('b').textContent : 'Straight flush') === real[i].name && (!i || real[i].score < real[i - 1].score)),
      mine: li.filter(x => x.classList.contains('me')).map(x => x.querySelector('b').textContent).join(), paused: app.T.paused, close: last.top > 0 && last.bottom <= innerHeight, wide: box.scrollWidth > box.clientWidth,
    };
  });
  check(`${tag}: ten hands, best first`, r.right);
  check(`${tag}: yours is marked, the game waits`, r.mine === 'Pair' && r.paused, r.mine);
  check(`${tag}: fits, and the way back is on screen`, r.close && !r.wide);
  await page.click('#hands .primary');
  check(`${tag}: back to the game`, await page.evaluate(() => document.getElementById('ui').hidden && !app.T.paused));
  await start(page, 'hearts', 4);
  check(`${tag}: only in poker`, await page.evaluate(() => document.getElementById('handsBtn').hidden));
  await page.context().close();
}
async function games(browser, url, size) {
  const page = await open(browser, url, size);
  for (const [game, n] of [['allfours', 4], ['hearts', 4], ['spades', 4], ['rummy', 3], ['rummy', 6], ['rommie', 4], ['kalooki', 4], ['president', 7], ['holdem', 4], ['holdem', 10], ['draw', 3], ['draw', 8], ['blackjack', 1], ['well', 2]]) {
    await start(page, game, n);
    const seen = new Map();
    for (let k = 0; k < 90; k++) {
      const more = await page.evaluate(() => { // one move for whoever is next
        const T = app.T, s = T.state, G = T.G, w = G.waiting(s);
        if (s.over) return false;
        const i = w.includes(0) ? 0 : w[0];
        if (i != null) G.apply(s, i, G.bot(s, i)); else if (s.auto != null) G.advance(s);
        if (s.over) return false;
        render(T.view(0));
        document.getElementById('summary').hidden = true;
        return true;
      });
      if (!more) break;
      for (const raise of [false, true]) {
        if (raise && !(await page.evaluate(() => { const r = app.view.mine && app.view.buttons.some(b => b.amount); if (r) { app.panel = 'raise'; render(app.view); } return r; }))) continue;
        const bad = await page.evaluate(problems);
        for (const b of bad) if (!seen.has(b.split(':')[0])) { seen.set(b.split(':')[0], b); await page.screenshot({ path: path.join(out, `layout-${game}${n}-${size.join('x')}-${seen.size}.png`) }); }
        if (raise) await page.evaluate(() => { app.panel = null; render(app.view); });
      }
    }
    check(`${game} ${size.join('x')}, ${n} players`, !seen.size, [...seen.values()].join(' | '));
  }
  await page.context().close();
}
(async () => {
  const srv = await serve(path.resolve(__dirname, '..')), browser = await chromium.launch(), only = process.argv[2], sizes = process.argv[3] ? SIZES.filter(s => process.argv[3].split(',').includes(s.join('x'))) : SIZES;
  const jobs = sizes.flatMap(s => [only !== 'games' && (() => blackjack(browser, srv.url, s)), only !== 'blackjack' && (() => games(browser, srv.url, s)), only !== 'blackjack' && (() => hands(browser, srv.url, s))]).filter(Boolean);
  await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await jobs.shift()().catch(e => check('ran', false, e.message.split('\n')[0])); }));
  console.log(failed ? `${failed} FAILED` : 'all layout checks passed');
  process.exitCode = failed ? 1 : 0;
  await browser.close();
  srv.close();
})();
