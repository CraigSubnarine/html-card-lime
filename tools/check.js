// Quick rules check for Card Lime, no browser: loads the game's plain scripts in Node (in page order, so they share
// globals as in the browser), then has computer players play whole games of each card game and checks that no card
// or chip goes missing, that nobody's view shows another player's hidden cards, and a few rules by hand.
// Run from the game folder: node tools/check.js [matches per game] [games...]   (name games to play only those, e.g. side by side)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
for (const f of ['cards', 'table', 'hearts', 'allfours', 'spades', 'rummy', 'rommie', 'kalooki', 'president', 'holdem', 'draw', 'realcards', 'blackjack', 'realblackjack', 'well']) vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  return ok;
};
const N = Number(process.argv[2]) || 60;
PK_ITERS = 25;

// ---------- Poker hands ----------
const rank = cs => bestHand(cs.split(' ')).score;
const ladder = ['2S 3S 4S 5S 6S', '9C 9D 9H 9S 2D', 'KC KD KH 2S 2D', '2H 7H 9H JH KH', 'AS 2D 3C 4H 5S', '7C 7D 7H KS 2D', 'JC JD 4H 4S AD', 'TC TD 4H 5S AD', 'AC KD 9H 5S 3D'];
for (let k = 0; k + 1 < ladder.length; k++) check(`poker: ${ladder[k]} beats ${ladder[k + 1]}`, rank(ladder[k]) > rank(ladder[k + 1]));
check('poker: wheel is a 5-high straight', bestHand('AS 2D 3C 4H 5S'.split(' ')).name === 'Straight' && rank('AS 2D 3C 4H 5S') < rank('2S 3D 4C 5H 6S'));
check('poker: best 5 of 7', bestHand('AS KS QS JS TS 2D 3C'.split(' ')).name === 'Straight flush');
check('poker: kicker decides', rank('AS AD KC 7H 2S') > rank('AH AC QC 7D 2C'));
check('poker: split pot ties', rank('AS AD KC 7H 2S') === rank('AH AC KD 7C 2D'));

// ---------- Rummy melds ----------
for (const [cs, want] of [['7S 7H 7D', 'set'], ['7S 7H 7D 7C', 'set'], ['AS 2S 3S', 'run'], ['QS KS AS', 'run'], ['KS AS 2S', null], ['5H 6H 8H', null], ['5H 6H 7D', null], ['9C TC JC QC KC', 'run'], ['7S 7H', null]])
  check(`rummy: ${cs} is ${want}`, rmMeldType(cs.split(' ')) === want);
check('rummy: the bot finds the melds that leave least', rmBest('7S 7H 7D 7C 8D 9D 2C'.split(' ')).dead === 2 && rmBest('7S 7H 7D 8D 9D 2C'.split(' ')).dead === 16);
check('rummy: a run laid off at the top', rmFits(['QS', 'KS'], 'AS') && rmFits(['9H', 'TH', 'JH'], '8H') && !rmFits(['9H', 'TH', 'JH'], 'KH'));

// ---------- Side pots ----------
{
  const T = createTable('holdem', ['A', 'B', 'C'].map(name => ({ name, kind: 'bot' })), { rnd: seeded(1) });
  const s = T.state;
  Object.assign(s, { chips: [0, 0, 500], contrib: [100, 300, 300], folded: [false, false, false], in: [true, true, true], board: ['2C', '7D', '9H', 'JS', '3C'], button: 0 });
  s.hole = [['AS', 'AD'], ['KS', 'KD'], ['QS', '4D']]; // A best, then B, then C
  pkAward(s, [0, 1, 2]);
  check('holdem: side pots go to the best hand each player could win', s.chips.join() === '300,400,500', s.chips.join());
}

// ---------- All Fours by hand ----------
{
  const four = () => createTable('allfours', ['A', 'B', 'C', 'D'].map(name => ({ name, kind: 'bot' })), { rnd: seeded(11) });
  let T = four(), s = T.state, beggar = afNext(s.dealer);
  s.scores = [0, 0];
  s.hands[beggar] = s.hands[beggar].filter(c => c[1] !== s.trump);
  check('all fours: no trumps means you must beg', !T.G.apply(s, beggar, { t: 'stand' }) && T.G.apply(s, beggar, { t: 'beg' }) && s.phase === 'give');
  const old = s.trump, had = s.hands.map(h => h.length);
  T.G.apply(s, s.dealer, { t: 'run' });
  const grew = s.hands.map((h, i) => h.length - had[i]);
  check('all fours: running the pack deals 3 more each and a new trump (or a new deal)', s.phase === 'play' ? s.trump !== old && grew.every(g => g === grew[0] && (g === 3 || g === 6)) : s.hands.every(h => h.length === 6), `${grew}, trumps ${old} then ${s.trump}`);
  T = four(); s = T.state;
  Object.assign(s, { phase: 'play', trump: 'H', scores: [0, 0], o: { ...s.o, noUnder: true }, hands: [['QH', '2C'], ['JH', '3C'], ['4S', '5S'], ['9H', '6C']], trick: [{ s: 1, c: 'KD' }, { s: 2, c: '7H' }], turn: 3, held: [['QH'], ['JH'], [], ['9H']], won: [[], []], got: [[], []] });
  check('all fours: no under-trumping (a lower trump only with nothing else to play)', afLegal(s, 3).join() === '9H,6C');
  s.trick = [{ s: 0, c: 'QH' }, { s: 1, c: 'JH' }, { s: 2, c: '4S' }, { s: 3, c: '6C' }];
  s.phase = 'collect'; s.winner = 0; s.hands = [[], [], [], []];
  T.G.advance(s);
  check('all fours: catching the jack is Hang Jack, 3 points', s.got[0].some(l => l.startsWith('Hang Jack')) && s.got[0].some(l => l.startsWith('High')), JSON.stringify(s.got));
}

// ---------- Kalooki melds ----------
check('kalooki: a set with a joker and duplicates', klMelds(['7S', '7s', '*1']).some(m => m.type === 'set'));
check('kalooki: a run with a joker in the gap', klMelds(['5H', '*2', '7H', '8H']).some(m => m.type === 'run' && m.lo === 5));
check('kalooki: no going round the corner', !klMelds(['KH', 'AH', '2H', '3H']).length && klMelds(['JH', 'QH', 'KH', 'AH']).length === 1);
check('kalooki: lay down two sets of different ranks only', !!klPartition(['7S', '7H', '7D', '9C', '9c', '*1'], [2, 0]) && !klPartition(['7S', '7H', '7D', '7s', '7h', '7d'], [2, 0]));
check('kalooki: swap the real card for a joker in your own run', klFit({ type: 'run', suit: 'H', lo: 5, cards: ['5H', '*2', '7H', '8H'], by: 0 }, '6h', 0)?.joker === '*2');
check("kalooki: in another player's run the joker moves to the end", klFit({ type: 'run', suit: 'H', lo: 5, cards: ['5H', '*2', '7H', '8H'], by: 1 }, '6H', 0)?.meld.cards.join() === '5H,6H,7H,8H,*2');

// ---------- Rommie and President by hand ----------
{
  const seven = { size: 7, min: 3, end: 'full' }, three = { size: 3, min: 2, end: 'full' }, cs = t => t.split(' ');
  check('rommie: a set of 4 and a run of 3 can show', roCanShow(seven, cs('7S 7H 7D 7C 4H 5H 6H')));
  check('rommie: a run of 7 can show', roCanShow(seven, cs('2C 3C 4C 5C 6C 7C 8C')));
  check('rommie: aces are low only', !roCanShow(seven, cs('QH KH AH 2S 2D 2C 9D')) && roBest(cs('AH 2H 3H'), 3).groups.length === 1);
  check('rommie: two groups and 1 loose card only with that house rule', !roCanShow(seven, cs('7S 7H 7D 4H 5H 6H KC')) && roCanShow({ ...seven, end: 'loose' }, cs('7S 7H 7D 4H 5H 6H KC')));
  check('rommie: no group at all makes an ace 11', roBest(cs('AS 5D 9C'), 2).pts === 25 && roBest(cs('AS 5D 5C'), 2).pts === 1);
  check('rommie 3 cards: a pair is a group, but only 3 shows', roBest(cs('4H 5H 9C'), 2).pts === 9 && !roCanShow(three, cs('4H 5H 9C')) && roCanShow(three, cs('4H 5H 6H')));
  check('president: beat it with as many cards, higher', prCanLay(cs('9S 9H'), { cs: cs('7S 7D'), rank: prRankOf('7S', false) }, false) && !prCanLay(cs('9S'), { cs: cs('7S 7D'), rank: 4 }, false) && !prCanLay(cs('9S 8H'), null, false));
  check('president: a revolution flips the order', prRankOf('3S', true) > prRankOf('2S', true) && prRankOf('*1', true) > prRankOf('3S', true));
}

// ---------- Whole games by computer players ----------
const hidden = (T, me) => { // other players' secret cards, as they appear in a view
  const s = T.state, g = T.G.id, out = [];
  for (let j = 0; j < s.names.length; j++) {
    if (j === me) continue;
    if (['hearts', 'rummy', 'allfours', 'spades', 'kalooki', 'rommie', 'president'].includes(g)) out.push(...s.hands[j]);
    if ((g === 'holdem' || g === 'draw') && s.hole[j] && !(s.phase === 'result' && s.showdown && !s.folded[j])) out.push(...s.hole[j]);
    if (g === 'well') out.push(...s.stacks[j]);
  }
  return out;
};
function conserve(T) {
  const s = T.state, g = T.G.id;
  let cards = null;
  if (g === 'hearts') cards = [...s.hands.flat(), ...s.trick.map(t => t.c), ...s.taken.flat()];
  if (g === 'rummy') cards = [...s.hands.flat(), ...s.stock, ...s.discard, ...s.melds.flatMap(m => m.cards)];
  if (g === 'holdem' && s.hole) cards = [...s.hole.flat().filter(Boolean), ...s.board, ...s.deck];
  if (g === 'draw' && s.hole) cards = [...s.hole.flat().filter(Boolean), ...s.deck, ...s.discards];
  if (g === 'spades') cards = [...s.hands.flat(), ...s.trick.map(t => t.c)];
  if (g === 'allfours') cards = [...s.hands.flat(), ...s.trick.map(t => t.c), ...s.won.flat(), ...s.turned, ...s.deck];
  if (g === 'well') cards = [...s.stacks.flat(), ...s.pile];
  if (g === 'rommie') cards = [...s.hands.flat(), ...s.stock, ...s.discard];
  if (g === 'president') cards = [...s.hands.flat(), ...s.played];
  const size = g === 'kalooki' ? 108 : g === 'president' && s.o.jokers ? 54 : 52;
  if (g === 'kalooki') cards = [...s.hands.flat(), ...s.stock, ...s.discard, ...s.melds.flatMap(m => m.cards)];
  if (g === 'spades' && s.phase !== 'bid') cards = null; // (taken tricks aren't kept, only counted)
  if (cards && (cards.length !== size || new Set(cards).size !== size)) return `${cards.length} cards, ${new Set(cards).size} different`;
  if (g === 'holdem' || g === 'draw') { const total = s.chips.reduce((a, b) => a + b, 0) + (s.phase === 'result' || s.over ? 0 : s.contrib.reduce((a, b) => a + b, 0)); if (total !== s.n * PK_START) return `${total} chips`; }
  return null;
}
const sizes = { hearts: [4], allfours: [4], spades: [4], rummy: [2, 3, 4, 6], rommie: [2, 4, 6], kalooki: [2, 4, 6], president: [3, 4, 6, 10], holdem: [2, 3, 6, 10], draw: [2, 4, 6, 8], blackjack: [1, 3, 5, 10], well: [2, 3, 4] };
const ONLY = process.argv.slice(3);
for (const [g, counts] of Object.entries(sizes).filter(([g]) => !ONLY.length || ONLY.includes(g))) for (const n of counts) {
  const matches = g === 'holdem' || g === 'draw' ? Math.max(2, Math.round(N / 15)) : g === 'kalooki' ? Math.max(3, Math.round(N / 6)) : N;
  let moves = 0, lost = null, leak = null, err = null, hands = 0, won = Array(n).fill(0);
  const t0 = Date.now();
  for (let m = 0; m < matches && !err; m++) {
    const house = m % 2 ? { twoClears: true, revolution: true, jokers: true, win: 'titles', end: ['full', 'loose', 'any'][m % 3], blindNil: true } : {};
    const T = createTable(g, Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: 'bot' })), { rnd: seeded(m * 7 + n), length: m % 2 ? 'short' : 'standard', ...house });
    try {
      moves += playOut(T, 40000, T => {
        lost ??= conserve(T) && `${conserve(T)} in phase ${T.state.phase}`;
        if (!leak && T.G.id !== 'blackjack') for (let me = 0; me < n && !leak; me++) {
          const v = JSON.stringify(T.view(me));
          const seen = hidden(T, me).find(c => v.includes(`"${c}"`));
          if (seen) leak = `seat ${me} can see ${seen} in phase ${T.state.phase}`;
        }
      });
    } catch (e) { err = e.message; }
    const s = T.state;
    if (!err && !s.over) err = 'never finished';
    if (s.over) {
      won[s.over.places[0]]++;
      if (new Set(s.over.places).size !== n) err = `places ${s.over.places}`;
      hands += s.hand ?? s.round ?? s.flips ?? 0;
    }
  }
  check(`${g} with ${n}: ${matches} games finish`, !err, err ?? `${Math.round(moves / matches)} moves, ${(hands / matches).toFixed(1)} hands a game, wins by seat ${won.join('/')}, ${Date.now() - t0} ms`);
  check(`${g} with ${n}: nothing goes missing`, !lost, lost ?? '');
  check(`${g} with ${n}: no peeking`, !leak, leak ?? '');
}
// ---------- Rommie: showing a winning hand ----------
{
  const rig = (hand, phase = 'throw', took = null) => { const T = createTable('rommie', [{ name: 'A', kind: 'me' }, { name: 'B', kind: 'me' }], { rnd: seeded(1), length: 'short' }); const s = T.state; s.turn = 0; s.phase = phase; s.took = took; s.hands[0] = hand; return T; };
  const ways = [['nothing picked', {}], ['the throw picked', { c: 'KD', cs: ['KD'] }], ['the three winners picked', { c: '7S', cs: ['7S', '7H', '7D'] }]];
  for (const [how, m] of ways) { const T = rig(['7S', '7H', '7D', 'KD']), v = T.view(0); check(`rommie: Show works with ${how}`, GAMES.rommie.valid('show', m.cs ?? [], v) && T.act(0, { t: 'show', ...m }) && T.state.over.places[0] === 0); }
  let T = rig(['7S', '7H', '7D', 'KD']);
  check('rommie: a losing pick cannot be shown', !GAMES.rommie.valid('show', ['7S'], T.view(0)) && !T.act(0, { t: 'show', c: '7S', cs: ['7S'] }) && !T.act(0, { t: 'show', c: '7S', cs: ['7S', '7H', 'KD'] }));
  T = rig(['7S', '7H', '7D'], 'draw');
  check('rommie: a winning hand can be shown before drawing', T.view(0).buttons.some(b => b.move.t === 'show') && T.act(0, { t: 'show' }) && T.state.over.places[0] === 0);
  T = rig(['7S', '7H', '2D'], 'draw');
  check('rommie: a losing hand has no Show before drawing', !T.view(0).buttons.some(b => b.move.t === 'show') && !T.act(0, { t: 'show' }));
}

// ---------- Real cards: the phones keep the chips ----------
check('holdem: chips bet by someone who then folds stay in the pot', pkPots({ contrib: [300, 100, 120], names: ['A', 'B', 'C'] }, [1, 2]).reduce((a, p) => a + p.amount, 0) === 520);
for (const g of ['holdem-real', 'draw-real'].filter(g => !ONLY.length || ONLY.includes(g))) {
  const tally = s => s.chips.reduce((a, b) => a + b, 0) + s.left.reduce((a, b) => a + b, 0) + (['result', 'done'].includes(s.phase) ? 0 : s.contrib.reduce((a, b) => a + b, 0)), paid = s => s.paidIn.reduce((a, b) => a + b, 0);
  const seen = new Set();
  let bad = null, ended = 0, buys = 0, fixes = 0;
  for (let m = 0; m < 150 && !bad; m++) {
    const rnd = seeded(m + 1), n = 2 + (m % 9), T = createTable(g, Array.from({ length: Math.min(n, GAMES[g].max) }, (_, i) => ({ name: `P${i}`, kind: i ? 'guest' : 'me' })), { rnd, length: 'short', rebuy: m % 3 > 0, fixed: m % 2 > 0, chips: '500' });
    T.stop();
    const s = T.state, pick = a => a[Math.floor(rnd() * a.length)];
    for (let k = 0; k < 1500 && !s.over && !bad; k++) {
      const i = T.G.waiting(s)[0], v = T.view(i), buyer = s.names.findIndex((_, j) => rlCanBuy(s, j));
      seen.add(s.phase === 'deal' ? s.step : s.phase);
      if (buyer >= 0 && rnd() < 0.3) { T.act(buyer, { t: 'buy' }); buys++; continue; }
      if (k === 200 && m % 5 === 0 && T.seats[1]) { T.seats[1].kind = 'bot'; T.view(0); continue; } // one leaves
      if (k === 400 && m % 5 === 0 && T.seats[1]) { T.seats[1].kind = 'guest'; T.view(0); continue; } // and comes back
      if (T.isBot(i)) { if (!T.act(i, T.G.bot(s, i))) bad = `bot refused in ${s.phase}`; continue; }
      let b = pick(v.buttons.filter(b => !['end', 'buy'].includes(b.move.t) || k > 900));
      if (!b) { bad = `no button in ${s.phase}`; break; }
      if (b.move.t === 'fix') fixes++;
      const move = b.amount ? { t: 'raise', to: rnd() < 0.3 ? b.amount.max : b.amount.min } : b.move;
      if (!T.act(i, move)) bad = `refused ${JSON.stringify(move)} in ${s.phase}`;
      if (tally(s) !== paid(s)) bad = `${tally(s)} chips of ${paid(s)} in ${s.phase} after ${JSON.stringify(move)}`;
      if (s.chips.some(c => c < 0)) bad = 'chips below zero';
    }
    if (s.over) { ended++; if (new Set(s.over.places).size !== s.n) bad = 'places'; }
  }
  check(`${g}: chips add up through betting, splits, fixes, buy-ins and leavers`, !bad && ended > 30 && buys > 5 && fixes > 20, bad ?? `${ended} ended, ${buys} buy-ins, ${fixes} fixes`);
  const want = g === 'draw-real' ? ['five', 'swap', 'bet', 'who', 'result'] : ['hole', 'flop', 'turn', 'river', 'rest', 'bet', 'who', 'result'];
  check(`${g}: every step comes up`, want.every(x => seen.has(x)), [...seen].join(' '));
  // Side pots by hand, a split, and a sleeping phone.
  const T = createTable(g, ['A', 'B', 'C'].map((name, i) => ({ name, kind: i ? 'guest' : 'me' })), { rnd: seeded(1) }), s = T.state;
  T.stop();
  Object.assign(s, { chips: [0, 0, 500], contrib: [100, 300, 300], folded: [false, false, false], in: [true, true, true], button: 1 });
  rlShow(s);
  check(`${g}: the main pot, then the side pot`, s.pots.map(p => `${p.amount}:${p.who}`).join(' ') === '300:0,1,2 400:1,2' && !T.act(2, { t: 'pick', i: 0 }));
  T.seats[1].away = true;
  check(`${g}: the host can tap for a sleeping phone, and only the host`, !T.isBot(1) && !T.act(2, { t: 'for', seat: 1, m: { t: 'pick', i: 0 } }) && T.view(0).buttons.some(b => b.move.t === 'for') && T.act(0, { t: 'for', seat: 1, m: { t: 'pick', i: 0 } }) && T.act(0, { t: 'for', seat: 1, m: { t: 'pay' } }));
  T.seats[1].away = false;
  T.act(1, { t: 'pick', i: 1 }); T.act(1, { t: 'pick', i: 2 }); T.act(1, { t: 'pay' });
  check(`${g}: a split side pot pays out`, s.chips.join() === '300,200,700', s.chips.join());
}

// ---------- Blackjack with real cards ----------
if (!ONLY.length || ONLY.includes('blackjack-real')) {
  const g = 'blackjack-real', seen = new Set(), sum = a => a.reduce((x, y) => x + y, 0);
  let bad = null, ended = 0, buys = 0;
  for (let m = 0; m < 200 && !bad; m++) {
    const rnd = seeded(m + 1), T = createTable(g, Array.from({ length: 2 + (m % 9) }, (_, i) => ({ name: `P${i}`, kind: i ? 'guest' : 'me' })), { rnd, dealer: m % 2 ? 'turns' : 'host', rebuy: m % 3 > 0, chips: '500' }), s = T.state, pick = a => a[Math.floor(rnd() * a.length)];
    T.stop();
    for (let k = 0; k < 1200 && !s.over && !bad; k++) {
      if (m % 5 === 0 && k === 150) { T.seats[1].kind = 'bot'; T.view(0); continue; }
      if (m % 5 === 0 && k === 300) { T.seats[1].kind = 'guest'; T.view(0); continue; }
      const can = [...s.names.keys()].filter(i => T.G.canAct(s, i)), i = rnd() < 0.5 ? T.G.waiting(s)[0] : pick(can);
      if (T.isBot(i)) { if (T.G.waiting(s).includes(i) && !T.act(i, T.G.bot(s, i))) bad = `bot refused in ${s.phase}`; continue; }
      const v = T.view(i), b = pick(v.buttons.filter(b => b.move.t !== 'end' || k > 900));
      if (!b) { if (T.G.waiting(s).includes(i) && !(s.phase === 'bet' && !rbToBet(s).length)) bad = `stuck in ${s.phase}`; else if (s.phase === 'bet' && !rbToBet(s).length) { const j = can.find(j => rbCanBuy(s, j)); if (j == null || !T.act(j, { t: 'buy' })) T.act(rbBoss(s), { t: 'end' }); } continue; }
      const move = b.move.t === 'bet' ? { t: 'bet', n: 10 + Math.floor(rnd() * (s.chips[i] - 9)) } : b.move;
      if (move.t === 'buy') buys++;
      if (!T.act(i, move)) bad = `refused ${JSON.stringify(move)} in ${s.phase}`;
      seen.add(`${s.phase}`).add(move.t).add(move.r);
      const riding = ['result', 'done'].includes(s.phase) ? 0 : sum(s.hands.flatMap(h => h ?? []).map(h => h.bet));
      if (sum(s.chips) + sum(s.bank) + riding !== sum(s.paidIn)) bad = `${sum(s.chips)} + ${sum(s.bank)} + ${riding} is not ${sum(s.paidIn)} after ${JSON.stringify(move)} in ${s.phase}`;
      if (s.chips.some(c => c < 0 || !Number.isInteger(c))) bad = 'chips below zero';
    }
    if (s.over) ended++;
  }
  const want = ['bet', 'skip', 'close', 'dealt', 'double', 'split', 'undo', 'settle', 'won', 'lost', 'tie', 'bj', 'rest', 'back', 'fix', 'next', 'endNow'];
  check('blackjack-real: chips and the dealer\'s side always add up', !bad && ended > 50 && buys > 5, bad ?? `${ended} ended, ${buys} buy-ins`);
  check('blackjack-real: every move comes up', want.every(x => seen.has(x)), want.filter(x => !seen.has(x)).join(' '));
  const T = createTable(g, ['Host', 'A', 'B'].map((name, i) => ({ name, kind: i ? 'guest' : 'me' })), {}), s = T.state;
  T.stop();
  T.act(1, { t: 'bet', n: 100 }); T.act(2, { t: 'bet', n: 50 });
  T.act(0, { t: 'dealt' }); T.act(2, { t: 'split' }); T.act(2, { t: 'double', k: 1 }); T.act(0, { t: 'settle' });
  check('blackjack-real: only the dealer marks hands', !T.act(1, { t: 'mark', r: 'won' }));
  T.act(0, { t: 'mark', r: 'bj' });
  check('blackjack-real: a split hand is never Blackjack', !T.act(0, { t: 'mark', r: 'bj' }));
  T.act(0, { t: 'mark', r: 'lost' }); T.act(0, { t: 'mark', r: 'won' });
  check('blackjack-real: 3 to 2, a split and a double pay right', s.chips.join() === '0,1150,1050' && s.bank[0] === -200, `${s.chips} ${s.bank}`);
  T.act(0, { t: 'fix' }); T.act(0, { t: 'rest', r: 'lost' });
  check('blackjack-real: fixing the payouts', s.chips.join() === '0,900,850' && s.bank[0] === 250, `${s.chips} ${s.bank}`);
}

console.log(failures ? `${failures} check(s) FAILED` : 'All checks passed');
process.exit(failures ? 1 : 0);
