// Suck the Well (beggar-my-neighbour): pure luck. The whole pack is dealt out face down. In turn (anticlockwise, the
// Caribbean way) everyone flips their top card onto the well. Flip an ace, king, queen or jack and the next player must
// pay 4, 3, 2 or 1 cards; if they flip a picture while paying, the debt passes on. If they pay it all without one, the
// player of the last picture sucks the well (takes the whole pile). Run out of cards and you're out; whoever gets every
// card wins. Your card flips by itself after a moment, so the game runs on its own; tap to flip faster.
const WELL_PAY = { A: 4, K: 3, Q: 2, J: 1 };
GAMES.well = {
  id: 'well', name: 'Suck the Well', min: 2, max: 4, bots: true,
  blurb: 'Beggar-my-neighbour: pay up for pictures, suck the well.',
  lengths: { short: '150 flips, then most cards wins', standard: 'Until someone has every card' },
  rules: [
    'All the cards are dealt out face down. Pure luck, no skill: it\'s about the noise you make.',
    'Take turns flipping your top card onto the well (play goes anticlockwise).',
    'Flip an <b>Ace</b> and the next player must pay <b>4</b> cards, a <b>King 3</b>, a <b>Queen 2</b>, a <b>Jack 1</b>. Flip a picture while you\'re paying and the next player has to pay you instead.',
    'Pay it all with no picture and whoever flipped the last picture <b>sucks the well</b>: the whole pile.',
    'Run out of cards and you\'re out. Get every card to win. Your card flips by itself after a moment; tap Flip to go faster.',
  ],
  start(names, opts) {
    const n = names.length, d = shuffle(newDeck(), opts.rnd ?? rand);
    const s = { names, n, stacks: names.map(() => []), pile: [], owe: 0, last: null, flips: 0, outs: [], cap: opts.length === 'short' ? 150 : 3000, auto: null, phase: 'flip' };
    d.forEach((c, k) => s.stacks[k % n].push(c));
    s.turn = Math.floor((opts.rnd ?? rand)() * n);
    s.deals = 1;
    s.auto = 1600;
    return s;
  },
  waiting: s => (s.phase === 'flip' ? [s.turn] : []),
  apply(s, i, m) {
    if (s.phase !== 'flip' || s.turn !== i || m.t !== 'flip') return false;
    wellFlip(s);
    return true;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'flip') wellFlip(s); // nobody tapped: it flips by itself
    else if (s.phase === 'collect') {
      const w = s.winner;
      s.stacks[w].push(...s.pile);
      s.said = `${s.names[w]} sucked the well! (${s.pile.length} cards)`;
      fx(s, 'out', 'Sucked the well!', w, s.pile.length >= 8);
      s.pile = [];
      s.owe = 0;
      s.last = null;
      s.turn = w;
      wellOuts(s);
      if (!wellEnd(s)) { s.phase = 'flip'; s.auto = 1600; }
    }
  },
  view(s, me) {
    const mine = s.phase === 'flip' && s.turn === me;
    return {
      layout: 'arc',
      seats: s.names.map((_, i) => ({ score: `${s.stacks[i].length} cards`, cards: Math.min(5, s.stacks[i].length), dim: !s.stacks[i].length, tag: s.phase === 'flip' && s.turn === i && s.owe ? `Pays ${s.owe}` : '' })),
      hand: [], handMode: 'none',
      center: [{ kind: 'board', cards: s.pile.slice(-3), slots: Math.min(3, s.pile.length), pot: s.pile.length ? `The well: ${s.pile.length}` : 'The well is empty' }],
      info: `${s.flips} flips${s.cap < 3000 ? ` of ${s.cap}` : ''}`,
      status: s.phase === 'collect' ? `${s.names[s.winner]} sucks the well!` : mine ? (s.owe ? `Pay ${s.owe}: flip!` : 'Your flip') : s.said ?? null,
      buttons: mine ? [{ label: s.owe ? `Flip (pay ${s.owe})` : 'Flip', move: { t: 'flip' }, primary: true }] : [],
      summary: null,
      out: !s.stacks[me].length && !(s.last === me && s.pile.length) && !s.over ? s.names.filter((_, i) => s.stacks[i].length).length + 1 : null,
    };
  },
  bot: () => ({ t: 'flip' }),
};

function wellFlip(s) {
  const i = s.turn, c = s.stacks[i].shift();
  s.pile.push(c);
  s.flips++;
  s.said = null;
  const pay = WELL_PAY[c[0]];
  if (pay) { s.owe = pay; s.last = i; } else if (s.owe && !--s.owe) return wellTake(s); // paid in full: the well goes to the last picture
  if (pay || !s.owe || !s.stacks[i].length) s.turn = wellNext(s, i); // (a payer keeps flipping until they've paid, or run out)
  if (s.owe && !s.stacks.some((st, k) => st.length && k !== s.last)) return wellTake(s); // nobody left to pay
  wellOuts(s);
  if (!wellEnd(s)) s.auto = 1600;
}
function wellTake(s) { s.phase = 'collect'; s.winner = s.last; s.auto = 1000; }
const wellNext = (s, i) => { for (let k = 1; k <= s.n; k++) { const j = (i - k + s.n * 2) % s.n; if (s.stacks[j].length) return j; } return i; };
// The order players ran out of cards (winning a well puts you back in), for the places at the end.
function wellOuts(s) {
  s.outs = s.outs.filter(k => !s.stacks[k].length);
  for (let k = 0; k < s.n; k++) if (!s.stacks[k].length && !s.outs.includes(k)) s.outs.push(k);
}
// Over when only one player still has cards and nobody owes, or at the flip limit (most cards wins).
function wellEnd(s) {
  const alive = s.names.map((_, i) => i).filter(i => s.stacks[i].length);
  if (s.flips < s.cap && (s.owe || alive.length > 1)) return false;
  const owner = s.owe ? s.last : alive[0] ?? s.last; // who the cards in the well belong to
  const count = i => s.stacks[i].length + (i === owner ? s.pile.length : 0);
  const places = s.names.map((_, i) => i).sort((a, b) => count(b) - count(a) || s.outs.indexOf(b) - s.outs.indexOf(a));
  s.phase = 'done';
  s.auto = null;
  s.over = { places, head: ['Cards'], rows: places.map(i => ({ seat: i, cells: [count(i)] })), note: `${s.flips} flips.` };
  return true;
}
