// Kalooki, the Trinidad way (pagat, after Samuel Alexander): contract rummy with two packs and four jokers (108 cards).
// Seven rounds, 12 cards each every round. Each round has a contract of sets (3+ cards of a rank, any suits) and runs
// (4+ in a row in one suit, ace low or high): you must lay the whole contract down at once before tacking cards onto
// any melds. Jokers stand in for anything (each meld needs one real card), and a real card can take a joker's place in
// a run. Everyone has 3 calls a round: take the discard out of turn, with a penalty card from the stock. First out of
// cards ends the round; the others score what's left in their hands. Lowest total after the last round wins.
// The second pack's cards have a lowercase suit ('Qs'); jokers are '*1' to '*4'.
const KL_CONTRACTS = [[2, 0], [1, 1], [0, 2], [3, 0], [2, 1], [1, 2], [0, 3]]; // [sets, runs] for rounds 1-7
const klText = ([a, b]) => [a && `${a} set${a > 1 ? 's' : ''}`, b && `${b} run${b > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
const klPenalty = c => (isJoker(c) ? 50 : 'KQJT'.includes(c[0]) ? 10 : c[0] === 'A' ? (isRed(c) ? 1 : 15) : +c[0]);
const klDeck = () => [...newDeck(), ...newDeck().map(c => c[0] + c[1].toLowerCase()), '*1', '*2', '*3', '*4'];
const klVal = (c, aceLow) => (c[0] === 'A' ? (aceLow ? 1 : 14) : rankOf(c));

GAMES.kalooki = {
  id: 'kalooki', name: 'Kalooki', min: 2, max: 6, bots: true,
  blurb: 'Trini contract rummy: two packs, jokers and calls.',
  lengths: { short: 'Rounds 1-4', standard: 'All 7 rounds' },
  rules: [
    'Two packs and four jokers. 12 cards each, every round. Lowest total after the last round wins.',
    'Each round has a <b>contract</b>: 1) two sets, 2) a set and a run, 3) two runs, 4) three sets, 5) a run and two sets, 6) two runs and a set, 7) three runs.',
    'A <b>set</b> is 3 or more cards of one rank (any suits; two sets in a contract must be different ranks). A <b>run</b> is 4 or more in a row in one suit; aces go low (A-2-3-4) or high (J-Q-K-A), not round the corner.',
    '<b>Jokers</b> stand in for any card. Each set or run needs at least one real card.',
    'On your turn: draw from the stock or take the top discard. Pick the cards for the whole contract and tap <b>Lay down</b>. Then, or on a later turn, <b>tack on</b> to any meld on the table (pick a card, tap the meld) and make more melds. End by <b>discarding</b> (never a joker).',
    'Holding the real card a joker stands for in a run? Tack it onto that run and the joker is yours (from someone else\'s run, the joker moves to the end instead).',
    '<b>Calls:</b> 3 a round. When it isn\'t your turn, tap Call to take the top discard, plus a penalty card from the stock.',
    'First out of cards ends the round: everyone else scores what\'s left in their hand. Jokers 50, black aces 15, red aces 1, pictures and tens 10, others their number.',
  ],
  start(names, opts) {
    const s = { names, n: names.length, scores: names.map(() => 0), round: 0, rounds: opts.length === 'short' ? 4 : 7, dealer: -1, rnd: opts.rnd ?? rand, auto: null };
    klDeal(s, true);
    return s;
  },
  waiting(s) {
    if (s.phase === 'draw' || s.phase === 'meld') return [s.turn];
    if (s.phase === 'score') return s.names.map((_, i) => i).filter(i => !s.ready[i]);
    return [];
  },
  canAct: (s, i) => GAMES.kalooki.waiting(s).includes(i) || klCanCall(s, i),
  // A computer player calls a discard that would let it lay down its contract (unless the player to draw takes it).
  interrupt(s, isBot) {
    const top = s.discard[s.discard.length - 1];
    if (s.phase !== 'draw' || s.called || !top) return null;
    if (isBot(s.turn) && GAMES.kalooki.bot(s, s.turn).from === 'discard') return null;
    for (let k = 1; k < s.n; k++) {
      const i = (s.turn + k) % s.n;
      if (isBot(i) && klCanCall(s, i) && !s.down[i] && klFind([...s.hands[i], top], KL_CONTRACTS[s.round]) && !klFind(s.hands[i], KL_CONTRACTS[s.round])) return [i, { t: 'call' }];
    }
    return null;
  },
  delay: s => (s.phase === 'draw' ? 1400 : null), // computer players think a moment before drawing, so people can call
  apply(s, i, m) {
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; klNextRound(s); }
      return true;
    }
    if (m.t === 'call') {
      if (!klCanCall(s, i)) return false;
      const top = s.discard.pop(), extra = klDraw(s);
      s.hands[i] = sortCards([...s.hands[i], top, ...(extra ? [extra] : [])], true);
      s.calls[i]--;
      s.called = true;
      s.said[i] = `Called ${cardName(top)}`;
      fx(s, 'say', 'Call!', i);
      return true;
    }
    if (s.turn !== i) return false;
    const h = s.hands[i];
    if (s.phase === 'draw' && m.t === 'draw') {
      const top = s.discard[s.discard.length - 1];
      let c;
      if (m.from === 'discard') { if (!top || s.called) return false; c = s.discard.pop(); s.said[i] = `Took ${cardName(c)}`; s.took = c; }
      else { c = klDraw(s); if (!c) return klVoid(s), true; s.said[i] = 'Drew'; s.drew = c; }
      s.hands[i] = sortCards([...h, c], true);
      s.phase = 'meld';
      return true;
    }
    if (s.phase !== 'meld') return false;
    if (m.t === 'down') {
      const cs = m.cs ?? [], melds = !s.down[i] && hasAll(h, cs) ? klPartition(cs, KL_CONTRACTS[s.round]) : null;
      if (!melds) return false;
      s.hands[i] = without(h, cs);
      for (const x of melds) s.melds.push({ ...x, by: i });
      s.down[i] = true;
      s.said[i] = 'Laid down!';
      fx(s, 'say', 'Down!', i);
    } else if (m.t === 'meld') {
      const cs = m.cs ?? [], x = s.down[i] && hasAll(h, cs) ? klMelds(cs)[0] : null;
      if (!x) return false;
      s.hands[i] = without(h, cs);
      s.melds.push({ ...x, by: i });
      s.said[i] = 'Melded';
    } else if (m.t === 'layoff') {
      const k = m.m ?? s.melds.findIndex(x => klFit(x, m.c, i)), meld = s.melds[k];
      const fit = s.down[i] && meld && h.includes(m.c) ? klFit(meld, m.c, i) : null;
      if (!fit) return false;
      s.hands[i] = without(h, [m.c]);
      s.melds[k] = { ...meld, ...fit.meld };
      if (fit.joker) s.hands[i] = sortCards([...s.hands[i], fit.joker], true); // took a joker back from your own run
      s.said[i] = fit.swap ? 'Swapped a joker' : 'Tacked on';
      if (fit.swap) fx(s, 'say', 'Joker!', i);
    } else if (m.t === 'discard') {
      if (!h.includes(m.c) || (isJoker(m.c) && !h.every(isJoker))) return false;
      s.hands[i] = without(h, [m.c]);
      s.discard.push(m.c);
      s.lastBy = i;
      s.said[i] = `Threw ${cardName(m.c)}`;
      if (s.hands[i].length) { klNextTurn(s); return true; }
    } else return false;
    if (!s.hands[i].length) klEndRound(s, i);
    return true;
  },
  advance(s) { s.auto = null; if (s.phase === 'score') { s.ready.fill(true); klNextRound(s); } },
  valid(t, cs, v) {
    if (t === 'down') return !v.down && klPartition(cs, v.contract) != null;
    if (t === 'meld') return v.down && cs.length >= 3 && klMelds(cs).length > 0;
    if (t === 'layoff') return v.down && cs.length === 1 && v.center[1].melds.some(m => klFit(m, cs[0], v.me));
    if (t === 'discard') return cs.length === 1 && (!isJoker(cs[0]) || v.hand.every(h => isJoker(h.c)));
    return false;
  },
  view(s, me) {
    const mine = s.turn === me, drawing = mine && s.phase === 'draw', melding = mine && s.phase === 'meld', down = s.down[me];
    const top = s.discard[s.discard.length - 1], contract = KL_CONTRACTS[s.round];
    let status = null, buttons = [];
    if (drawing) {
      status = 'Draw a card from the stock or the discard pile';
      buttons = [{ label: 'Draw', move: { t: 'draw', from: 'stock' }, primary: true }];
      if (top && !s.called) buttons.push({ label: `Take ${cardName(top)}`, move: { t: 'draw', from: 'discard' } });
    } else if (melding && !down) {
      status = `Pick ${klText(contract)} and lay down, or discard`;
      buttons = [{ label: 'Lay down', move: { t: 'down' }, pick: 'valid' }, { label: 'Discard', move: { t: 'discard' }, pick: 'valid', primary: true }];
    } else if (melding) {
      status = 'Tack on or meld if you can, then discard';
      buttons = [{ label: 'Meld', move: { t: 'meld' }, pick: 'valid' }, { label: 'Tack on', move: { t: 'layoff' }, pick: 'valid' }, { label: 'Discard', move: { t: 'discard' }, pick: 'valid', primary: true }];
    } else if (klCanCall(s, me)) buttons = [{ label: `Call ${cardName(top)} (${s.calls[me]} left)`, move: { t: 'call' } }];
    return {
      layout: 'arc',
      seats: s.names.map((_, i) => ({ score: `${s.scores[i]} pts`, cards: s.hands[i].length, tag: s.said[i] ?? '', sub: [s.down[i] ? 'Down' : '', i === me ? `${s.calls[i]} calls` : ''].filter(Boolean).join(' · ') })),
      hand: s.hands[me].map(c => ({ c, ok: melding, got: mine && (c === s.took || c === s.drew) })),
      handMode: 'pick',
      sortable: true,
      handNote: down ? '' : `To lay down: ${klText(contract)}`,
      contract, down, me,
      center: [
        { kind: 'piles', piles: [
          { label: `Stock ${s.stock.length}`, back: s.stock.length > 0, move: drawing ? { t: 'draw', from: 'stock' } : null },
          { label: 'Discard', top, move: drawing && top && !s.called ? { t: 'draw', from: 'discard' } : null },
        ] },
        { kind: 'melds', melds: s.melds.map((m, k) => ({ ...m, k, mine: m.by === me, move: melding && down ? { t: 'layoff', m: k } : null })) },
      ],
      info: `Round ${s.round + 1} of ${s.rounds}: ${klText(contract)}`,
      status, buttons,
      summary: s.phase === 'score' ? {
        title: s.last.winner == null ? 'The stock ran dry: deal again' : `${s.names[s.last.winner]} is out: Kalooki!`,
        head: ['Round', 'Total'], rows: s.scores.map((t, i) => ({ seat: i, cells: [s.last.winner == null ? '-' : `+${s.last.pts[i]}`, t] })),
        note: s.last.winner == null ? '' : 'Lowest total wins.', ready: s.ready[me],
      } : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'score') return { t: 'ready' };
    const h = s.hands[i], top = s.discard[s.discard.length - 1], contract = KL_CONTRACTS[s.round];
    if (s.phase === 'draw') {
      const useful = top && !s.called && (s.down[i] ? s.melds.some(m => klFit(m, top, i)) : !!klFind([...h, top], contract) && !klFind(h, contract));
      return { t: 'draw', from: useful ? 'discard' : 'stock' };
    }
    if (!s.down[i]) { const f = klFind(h, contract); if (f) return { t: 'down', cs: f.flat() }; }
    else {
      for (const c of [...h].sort((a, b) => isJoker(b) - isJoker(a))) { const k = s.melds.findIndex(m => klFit(m, c, i)); if (k >= 0) return { t: 'layoff', c, m: k }; }
      const extra = klCands(h)[0];
      if (extra) return { t: 'meld', cs: extra };
    }
    // Throw the costliest card that isn't helping (pairs and near-runs help until you're down).
    const pool = h.filter(c => !isJoker(c));
    if (!pool.length) return { t: 'discard', c: h[0] };
    const helps = c => (s.down[i] ? 0 : h.filter(x => x !== c && !isJoker(x) && (x[0] === c[0] || (suitOf(x) === suitOf(c) && Math.abs(rankOf(x) - rankOf(c)) <= 2))).length);
    return { t: 'discard', c: maxBy(pool, c => klPenalty(c) - 8 * helps(c)) };
  },
};

function klDeal(s, first = false) {
  if (first || !s.void) s.dealer = (s.dealer + 1) % s.n;
  const d = shuffle(klDeck(), s.rnd);
  s.deals = (s.deals ?? 0) + 1;
  s.hands = s.names.map(() => sortCards(d.splice(0, 12), true));
  while (isJoker(d[d.length - 1])) d.splice(Math.floor(s.rnd() * (d.length - 1)), 0, d.pop()); // never start the pile with a joker
  s.discard = [d.pop()];
  s.stock = d;
  s.melds = [];
  s.down = s.names.map(() => false);
  s.calls = s.names.map(() => 3);
  s.said = s.names.map(() => null);
  s.ready = s.names.map(() => false);
  s.refills = 0;
  s.void = false;
  s.turn = (s.dealer + 1) % s.n;
  s.lastBy = null;
  klStartTurn(s);
}
function klStartTurn(s) { s.phase = 'draw'; s.called = false; s.took = s.drew = null; }
function klNextTurn(s) { s.turn = (s.turn + 1) % s.n; klStartTurn(s); }
const klCanCall = (s, i) => s.phase === 'draw' && i !== s.turn && i !== s.lastBy && !s.called && s.calls[i] > 0 && s.discard.length > 0;
// The top of the stock; when it runs out, the discards (but the top one) are shuffled in. A second time voids the round.
function klDraw(s) {
  if (!s.stock.length) {
    if (s.refills >= 1 || s.discard.length < 2) return null;
    s.refills++;
    s.stock = shuffle(s.discard.splice(0, s.discard.length - 1), s.rnd);
  }
  return s.stock.pop();
}
function klVoid(s) { s.void = true; s.last = { winner: null, pts: s.names.map(() => 0) }; s.phase = 'score'; s.ready.fill(false); s.auto = 30000; }
function klNextRound(s) { if (!s.void) s.round++; klDeal(s); }
function klEndRound(s, w) {
  const pts = s.hands.map(h => h.reduce((a, c) => a + klPenalty(c), 0));
  pts.forEach((p, i) => { s.scores[i] += p; });
  s.last = { winner: w, pts };
  fx(s, 'out', 'Kalooki!', w, true);
  s.turn = null;
  if (s.round + 1 >= s.rounds) {
    s.phase = 'done';
    const places = s.names.map((_, i) => i).sort((a, b) => s.scores[a] - s.scores[b]);
    s.over = { places, head: ['Points'], rows: places.map(i => ({ seat: i, cells: [s.scores[i]] })), note: `${s.names[w]} went out in the last round.` };
  } else { s.phase = 'score'; s.ready.fill(false); s.auto = 30000; }
}

// ---------- Melds ----------
// The ways these cards can be one meld: [{ type: 'set', rank, cards }] and/or [{ type: 'run', suit, lo, cards }], where
// a run's cards are in order from value lo (1 = ace low ... 14 = ace high) and a joker takes the value of its place.
function klMelds(cs) {
  const real = cs.filter(c => !isJoker(c)), jokers = cs.filter(isJoker), out = [];
  if (!real.length) return out;
  if (cs.length >= 3 && real.every(c => c[0] === real[0][0])) out.push({ type: 'set', rank: real[0][0], cards: [...real, ...jokers] });
  if (cs.length >= 4 && real.every(c => suitOf(c) === suitOf(real[0]))) {
    const ace = real.some(c => c[0] === 'A');
    for (const aceLow of ace ? [true, false] : [true]) {
      const v = real.map(c => klVal(c, aceLow)).sort((a, b) => a - b);
      if (new Set(v).size !== v.length) continue;
      let lo = v[0], hi = v[v.length - 1], spare = jokers.length - (hi - lo + 1 - v.length);
      if (spare < 0) continue;
      while (spare > 0 && hi < (lo === 1 ? 13 : 14)) { hi++; spare--; }
      while (spare > 0 && lo > (hi === 14 ? 2 : 1)) { lo--; spare--; }
      if (spare > 0) continue;
      const byV = new Map(real.map(c => [klVal(c, aceLow), c])), js = [...jokers], cards = [];
      for (let x = lo; x <= hi; x++) cards.push(byV.get(x) ?? js.pop());
      out.push({ type: 'run', suit: suitOf(real[0]), lo, cards });
    }
  }
  return out;
}
// Can card c go on meld m (played by seat `me`)? { meld: the changed meld, swap, joker: a joker back to your hand } or null.
function klFit(m, c, me) {
  if (m.type === 'set') return isJoker(c) || c[0] === m.rank ? { meld: { cards: [...m.cards, c] } } : null;
  const hi = m.lo + m.cards.length - 1, top = m.lo === 1 ? 13 : 14, bottom = hi === 14 ? 2 : 1;
  if (isJoker(c)) return hi < top ? { meld: { cards: [...m.cards, c] } } : m.lo > bottom ? { meld: { cards: [c, ...m.cards], lo: m.lo - 1 } } : null;
  if (suitOf(c) !== m.suit) return null;
  for (const v of c[0] === 'A' ? [1, 14] : [rankOf(c)]) {
    if (v === m.lo - 1 && v >= bottom) return { meld: { cards: [c, ...m.cards], lo: v } };
    if (v === hi + 1 && v <= top) return { meld: { cards: [...m.cards, c] } };
    const k = v - m.lo;
    if (k >= 0 && k < m.cards.length && isJoker(m.cards[k])) { // a real card for a joker
      const cards = [...m.cards], joker = cards[k];
      cards[k] = c;
      if (m.by === me) return { meld: { cards }, swap: true, joker };
      if (hi < top) return { meld: { cards: [...cards, joker] }, swap: true }; // someone else's run: the joker moves to an end
      if (m.lo > bottom) return { meld: { cards: [joker, ...cards], lo: m.lo - 1 }, swap: true };
    }
  }
  return null;
}
// Splits all these cards into exactly the contract (sets of different ranks), or null. For the Lay down button.
function klPartition(cs, [ns, nr]) {
  if (cs.length > 15 || cs.length < ns * 3 + nr * 4) return null;
  const go = (left, ns, nr, ranks) => {
    if (!left.length) return ns || nr ? null : [];
    if (!ns && !nr) return null;
    const first = left[0], rest = left.slice(1);
    for (let mask = 0; mask < 1 << rest.length; mask++) {
      const group = [first], others = [];
      rest.forEach((c, k) => ((mask >> k) & 1 ? group : others).push(c));
      if (group.length < 3) continue;
      for (const m of klMelds(group)) {
        if (m.type === 'set' ? !ns || ranks.includes(m.rank) : !nr) continue;
        const more = go(others, ns - (m.type === 'set'), nr - (m.type === 'run'), m.type === 'set' ? [...ranks, m.rank] : ranks);
        if (more) return [m, ...more];
      }
    }
    return null;
  };
  return go([...cs].sort((a, b) => isJoker(a) - isJoker(b)), ns, nr, []); // (a real card first)
}

// ---------- Computer player ----------
// Small melds that could be made from a hand (sets of 3, runs of 4), fewest jokers first.
function klCands(h) {
  const real = h.filter(c => !isJoker(c)), J = h.filter(isJoker), out = [];
  const byR = {};
  for (const c of real) (byR[c[0]] ??= []).push(c);
  for (const g of Object.values(byR)) {
    if (g.length >= 3) out.push(g.slice(0, 3));
    if (g.length >= 2 && J.length >= 1) out.push([...g.slice(0, 2), J[0]]);
    if (J.length >= 2) out.push([g[0], J[0], J[1]]);
  }
  for (const su of SUITS) for (let v = 1; v <= 11; v++) {
    const run = [];
    let j = 0;
    for (let x = v; x < v + 4; x++) {
      const c = real.find(c => suitOf(c) === su && klVal(c, x === 1) === x && !run.includes(c));
      if (c) run.push(c); else if (j < J.length) run.push(J[j++]); else { run.length = 0; break; }
    }
    if (run.length === 4 && j < 4) out.push(run);
  }
  return out.sort((a, b) => a.filter(isJoker).length - b.filter(isJoker).length);
}
// A contract made of small melds from the hand: [[cards], ...], or null.
function klFind(h, [ns, nr]) {
  const cands = klCands(h).map(cs => ({ cs, m: klMelds(cs) })).filter(x => x.m.length);
  const go = (used, ns, nr, ranks, from) => {
    if (!ns && !nr) return [];
    for (let k = from; k < cands.length; k++) {
      const { cs, m } = cands[k];
      if (cs.some(c => used.has(c))) continue;
      const type = m.find(x => (x.type === 'set' ? ns && !ranks.includes(x.rank) : nr));
      if (!type) continue;
      cs.forEach(c => used.add(c));
      const more = go(used, ns - (type.type === 'set'), nr - (type.type === 'run'), type.type === 'set' ? [...ranks, type.rank] : ranks, k + 1);
      cs.forEach(c => used.delete(c));
      if (more) return [cs, ...more];
    }
    return null;
  };
  return go(new Set(), ns, nr, [], 0);
}
