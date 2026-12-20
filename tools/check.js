// Quick rules check for Card Lime, no browser: loads the game's plain scripts in Node (in page order, so they share
// globals as in the browser), then has computer players play whole games of each card game and checks that no card
// or chip goes missing, that nobody's view shows another player's hidden cards, and a few rules by hand.
// Run from the game folder: node tools/check.js [matches per game]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
for (const f of ['cards', 'table', 'hearts', 'blackjack', 'holdem', 'rummy']) vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });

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

// ---------- Whole games by computer players ----------
const hidden = (T, me) => { // other players' secret cards, as they appear in a view
  const s = T.state, g = T.G.id, out = [];
  for (let j = 0; j < s.names.length; j++) {
    if (j === me) continue;
    if (g === 'hearts' || g === 'rummy') out.push(...s.hands[j]);
    if (g === 'holdem' && s.hole[j] && !(s.phase === 'result' && s.showdown && !s.folded[j])) out.push(...s.hole[j]);
  }
  return out;
};
function conserve(T) {
  const s = T.state, g = T.G.id;
  let cards = null;
  if (g === 'hearts') cards = [...s.hands.flat(), ...s.trick.map(t => t.c), ...s.taken.flat()];
  if (g === 'rummy') cards = [...s.hands.flat(), ...s.stock, ...s.discard, ...s.melds.flatMap(m => m.cards)];
  if (g === 'holdem' && s.hole) cards = [...s.hole.flat().filter(Boolean), ...s.board, ...s.deck];
  if (cards && (cards.length !== 52 || new Set(cards).size !== 52)) return `${cards.length} cards, ${new Set(cards).size} different`;
  if (g === 'holdem') { const total = s.chips.reduce((a, b) => a + b, 0) + (s.phase === 'result' || s.over ? 0 : s.contrib.reduce((a, b) => a + b, 0)); if (total !== s.n * PK_START) return `${total} chips`; }
  return null;
}
const sizes = { hearts: [4], rummy: [2, 3, 4, 6], holdem: [2, 3, 6], blackjack: [1, 3, 5] };
for (const [g, counts] of Object.entries(sizes)) for (const n of counts) {
  const matches = g === 'holdem' ? Math.max(2, Math.round(N / 15)) : N;
  let moves = 0, lost = null, leak = null, err = null, hands = 0, won = Array(n).fill(0);
  const t0 = Date.now();
  for (let m = 0; m < matches && !err; m++) {
    const T = createTable(g, Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: 'bot' })), { rnd: seeded(m * 7 + n), length: m % 2 ? 'short' : 'standard' });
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
      hands += s.hand ?? s.round ?? 0;
    }
  }
  check(`${g} with ${n}: ${matches} games finish`, !err, err ?? `${Math.round(moves / matches)} moves, ${(hands / matches).toFixed(1)} hands a game, wins by seat ${won.join('/')}, ${Date.now() - t0} ms`);
  check(`${g} with ${n}: nothing goes missing`, !lost, lost ?? '');
  check(`${g} with ${n}: no peeking`, !leak, leak ?? '');
}
console.log(failures ? `${failures} check(s) FAILED` : 'All checks passed');
process.exit(failures ? 1 : 0);
