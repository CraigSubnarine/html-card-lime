// Five-card draw: the old-school poker. Same chips, blinds, betting and side pots as Hold'em (js/holdem.js), but five
// cards each and no shared cards: a round of betting, then everyone still in swaps up to 3 cards, then a second round
// and the showdown. Last player with chips wins.
const DR_STREETS = ['Before the draw', 'The draw', 'After the draw'];
GAMES.draw = {
  id: 'draw', name: 'Five-card draw', min: 2, max: 8, bots: true,
  blurb: 'Old-school poker: five cards, swap up to three, bet.',
  lengths: GAMES.holdem.lengths,
  rules: [
    'Everyone starts with <b>1000 chips</b>. Lose them all and you\'re out; the last player with chips wins.',
    'You get five cards only you can see. The two players after the dealer (D) put in the <b>blinds</b>, then there\'s a round of betting: <b>Check</b>, <b>Call</b>, <b>Raise</b> or <b>Fold</b>.',
    '<b>The draw:</b> everyone still in swaps up to 3 cards for new ones. Tap the cards to throw, then Swap (or Keep all).',
    'A second round of betting, then the best five-card hand wins the pot.',
    'Hands, best first: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card.',
  ],
  start(names, opts) {
    const s = { names, n: names.length, chips: names.map(() => PK_START), hand: 0, perLevel: opts.length === 'short' ? 4 : 8, rnd: opts.rnd ?? rand, button: -1, busted: [], auto: null, draw: true };
    pkNewHand(s);
    return s;
  },
  waiting: s => (s.phase === 'bet' || s.phase === 'swap' ? [s.turn] : s.phase === 'result' ? s.names.map((_, i) => i).filter(i => !s.ready[i]) : []),
  apply(s, i, m) {
    if (s.phase === 'swap' && s.turn === i && m.t === 'swap') {
      const cs = [...new Set(m.cs ?? [])];
      if (cs.length > 3 || !hasAll(s.hole[i], cs)) return false;
      if (cs.length > s.deck.length) { s.deck = shuffle([...s.deck, ...s.discards], s.rnd); s.discards = []; } // (a full table)
      s.hole[i] = sortCards([...without(s.hole[i], cs), ...s.deck.splice(s.deck.length - cs.length)]);
      s.discards.push(...cs);
      s.swapped[i] = true;
      s.said[i] = cs.length ? `Swapped ${cs.length}` : 'Kept all';
      const next = pkNextSeat(s, i, j => s.in[j] && !s.folded[j] && !s.swapped[j]);
      if (next >= 0) s.turn = next; else drStartBetting(s);
      return true;
    }
    return GAMES.holdem.apply(s, i, m);
  },
  advance(s) { s.auto = null; if (s.phase === 'result') { s.ready.fill(true); pkNewHand(s); } },
  valid: (t, cs) => t === 'swap' && cs.length >= 1 && cs.length <= 3,
  view(s, me) {
    const pot = s.contrib.reduce((a, b) => a + b, 0), show = s.phase === 'result' && s.showdown, mine = s.hole[me] ?? [];
    let { buttons, status } = pkActions(s, me, pot);
    const swapping = s.phase === 'swap' && s.turn === me;
    if (swapping) {
      buttons = [{ label: 'Swap', move: { t: 'swap' }, pick: 'valid', primary: true }, { label: 'Keep all', move: { t: 'swap', cs: [] } }];
      status = 'Pick up to 3 cards to swap';
    }
    return {
      layout: 'arc',
      seats: pkSeats(s, me, show),
      hand: mine.map(c => ({ c, ok: swapping, win: show && s.result.best[me]?.includes(c) })),
      handMode: swapping ? 'pick' : 'none',
      handNote: mine.length && !s.folded[me] ? bestHand(mine).name : '',
      center: [{ kind: 'board', cards: [], slots: 0, pot: pot ? `Pot ${pot}` : '' }],
      info: `Blinds ${s.blinds[0]}/${s.blinds[1]} · Hand ${s.hand}${['bet', 'swap'].includes(s.phase) ? ` · ${DR_STREETS[s.street]}` : ''}`,
      status, buttons, summary: null,
      out: !s.chips[me] && !s.in[me] && s.phase !== 'result' ? pkPlace(s, me) : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'result') return { t: 'ready' };
    if (s.phase === 'swap') return { t: 'swap', cs: drThrow(s.hole[i]) };
    return pkBot(s, i);
  },
};

function drStartSwap(s) {
  s.street = 1;
  s.phase = 'swap';
  s.swapped = s.names.map(() => false);
  s.turn = pkNextSeat(s, s.button, j => s.in[j] && !s.folded[j]);
}
function drStartBetting(s) {
  s.street = 2;
  s.bet.fill(0);
  s.max = 0;
  s.minRaise = s.blinds[1];
  s.raises = 0;
  s.acted.fill(false);
  const canAct = pkLive(s).filter(i => s.chips[i] > 0);
  if (canAct.length <= 1) return s.real ? rlShow(s) : pkAward(s, pkLive(s));
  s.phase = 'bet';
  s.turn = pkNextSeat(s, s.button, j => canAct.includes(j));
}

// ---------- Computer player ----------
// Which cards to throw: keep made hands, a pair's or trips' cards, four to a flush or an open straight; else the top two.
function drThrow(h) {
  const cat = handCategory(score5(h));
  if (cat >= 4) return []; // straight or better: stand pat
  const count = {};
  for (const c of h) count[c[0]] = (count[c[0]] || 0) + 1;
  if (cat >= 1) return h.filter(c => count[c[0]] === 1).slice(0, 3); // pair, two pair, trips: throw the odd cards
  for (const su of SUITS) { const f = h.filter(c => c[1] === su); if (f.length === 4) return h.filter(c => c[1] !== su); }
  const r = [...new Set(h.map(rankOf))].sort((a, b) => a - b);
  for (let k = 0; k + 3 < r.length; k++) if (r[k + 3] - r[k] === 3 && r[k + 3] < 14) return h.filter(c => rankOf(c) < r[k] || rankOf(c) > r[k + 3]);
  return byRank(h).slice(0, 3); // keep the two highest
}
function drEquity(hand, opps, iters = PK_ITERS) {
  const deck = without(newDeck(), hand), mine = score5(hand);
  let win = 0;
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < opps * 5; k++) { const j = k + Math.floor(Math.random() * (deck.length - k)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
    let ties = 1, lost = false;
    for (let o = 0; o < opps && !lost; o++) { const sc = score5(deck.slice(o * 5, o * 5 + 5)); if (sc > mine) lost = true; else if (sc === mine) ties++; }
    if (!lost) win += 1 / ties;
  }
  return win / iters;
}
