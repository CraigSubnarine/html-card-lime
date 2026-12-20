// Rummy: 2-6 players. Each turn: draw (from the stock or the top of the discard pile), meld sets (3-4 of a rank) and
// runs (3+ in a row in one suit; ace low or high, no wrapping), lay cards off on any meld on the table, then discard
// one. The first player out of cards wins the hand and scores the cards left in everyone else's hand.
const rmValue = c => (c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : +c[0]);
const rmDealt = n => (n === 2 ? 10 : n <= 4 ? 7 : 6);
function rmMeldType(cs) {
  if (cs.length < 3 || new Set(cs).size !== cs.length) return null;
  if (cs.every(c => c[0] === cs[0][0])) return cs.length <= 4 ? 'set' : null;
  if (!cs.every(c => c[1] === cs[0][1])) return null;
  const run = r => r.sort((a, b) => a - b).every((x, k) => !k || x === r[k - 1] + 1);
  return run(cs.map(c => (c[0] === 'A' ? 1 : rankOf(c)))) || run(cs.map(rankOf)) ? 'run' : null;
}
// A meld in table order: a run low to high (the ace at the top end only in a run up to the king).
const rmSort = cs => (rmMeldType(cs) === 'run' ? byRank(cs, !cs.some(c => c[0] === 'K')) : byRank(cs));
const rmFits = (meld, c) => !!rmMeldType([...meld, c]);

GAMES.rummy = {
  id: 'rummy', name: 'Rummy', min: 2, max: 6, bots: true,
  blurb: 'Draw, meld sets and runs, and be first out of cards.',
  lengths: { short: 'To 50 points (25 for two players)', standard: 'To 100 points (50 for two)' },
  rules: [
    'Each player gets 10 cards (2 players), 7 (3-4) or 6 (5-6). Be the first to get rid of all your cards.',
    'On your turn: <b>draw</b> one card, from the stock or the top of the discard pile. Then you may <b>meld</b> and <b>lay off</b>, and you finish by <b>discarding</b> one card.',
    'A meld is a <b>set</b> (3 or 4 cards of the same rank) or a <b>run</b> (3 or more in a row in one suit). Aces go low (A-2-3) or high (Q-K-A), not round the corner.',
    '<b>Lay off:</b> add a card to any meld on the table, yours or anyone\'s.',
    'A card you took from the discard pile can\'t go straight back.',
    'Go out (last card melded, laid off or discarded) and you score the cards left in every other hand: pictures 10, aces 1, others their number.',
    'Tap cards to pick them, then tap Meld, Lay off or Discard. To lay off on a particular meld, pick one card and tap the meld.',
  ],
  start(names, opts) {
    const s = { names, n: names.length, target: (opts.length === 'short' ? 50 : 100) / (names.length === 2 ? 2 : 1), scores: names.map(() => 0), hand: 0, dealer: -1, rnd: opts.rnd ?? rand, auto: null };
    rmDeal(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'draw' || s.phase === 'meld') return [s.turn];
    if (s.phase === 'score') return s.names.map((_, i) => i).filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; s.hand++; rmDeal(s); }
      return true;
    }
    if (s.turn !== i) return false;
    const h = s.hands[i];
    if (s.phase === 'draw' && m.t === 'draw') {
      if (m.from === 'discard') {
        if (!s.discard.length) return false;
        s.took = s.discard.pop();
        s.hands[i] = sortCards([...h, s.took], true);
        s.said[i] = `Took ${cardName(s.took)}`;
      } else {
        if (!s.stock.length && !rmRefill(s)) return rmEndHand(s, null), true;
        s.drew = s.stock.pop();
        s.hands[i] = sortCards([...h, s.drew], true);
        s.said[i] = 'Drew';
      }
      s.phase = 'meld';
      return true;
    }
    if (s.phase !== 'meld') return false;
    if (m.t === 'meld') {
      const cs = m.cs ?? [];
      if (!hasAll(h, cs) || !rmMeldType(cs)) return false;
      s.hands[i] = without(h, cs);
      s.melds.push({ cards: rmSort(cs), by: i });
      s.said[i] = 'Melded';
    } else if (m.t === 'layoff') {
      const meld = s.melds[m.m ?? s.melds.findIndex(x => rmFits(x.cards, m.c))]; // (the Lay off button: the first meld it fits)
      if (!meld || !h.includes(m.c) || !rmFits(meld.cards, m.c)) return false;
      s.hands[i] = without(h, [m.c]);
      meld.cards = rmSort([...meld.cards, m.c]);
      s.said[i] = 'Laid off';
    } else if (m.t === 'discard') {
      if (!h.includes(m.c) || (m.c === s.took && h.length > 1)) return false;
      s.hands[i] = without(h, [m.c]);
      s.discard.push(m.c);
      s.said[i] = `Threw ${cardName(m.c)}`;
      if (s.hands[i].length) return rmNextTurn(s), true;
    } else return false;
    if (!s.hands[i].length) rmEndHand(s, i);
    return true;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'score') { s.ready.fill(true); s.hand++; rmDeal(s); }
  },
  // Whether a button can act on the picked cards (the screen uses this to light the buttons up).
  valid(t, cs, v) {
    if (t === 'meld') return !!rmMeldType(cs);
    if (t === 'layoff') return cs.length === 1 && v.center[1].melds.some(m => rmFits(m.cards, cs[0]));
    if (t === 'discard') return cs.length === 1 && (cs[0] !== v.took || v.hand.length === 1);
    return false;
  },
  view(s, me) {
    const mine = s.turn === me, drawing = mine && s.phase === 'draw', melding = mine && s.phase === 'meld';
    const top = s.discard[s.discard.length - 1];
    let status = null, buttons = [];
    if (drawing) {
      status = 'Draw a card from the stock or the discard pile';
      buttons = [{ label: 'Draw', move: { t: 'draw', from: 'stock' }, primary: true }];
      if (top) buttons.push({ label: `Take ${cardName(top)}`, move: { t: 'draw', from: 'discard' } });
    } else if (melding) {
      status = 'Meld or lay off if you can, then discard';
      buttons = [{ label: 'Meld', move: { t: 'meld' }, pick: 'valid' }, { label: 'Lay off', move: { t: 'layoff' }, pick: 'valid' }, { label: 'Discard', move: { t: 'discard' }, pick: 'valid', primary: true }];
    }
    return {
      layout: 'arc',
      seats: s.names.map((_, i) => ({ score: `${s.scores[i]} pts`, cards: s.hands[i].length, tag: s.said[i] ?? '' })),
      hand: s.hands[me].map(c => ({ c, ok: melding, got: c === s.took || c === s.drew ? mine : false })),
      handMode: 'pick',
      sortable: true,
      took: mine ? s.took : null,
      center: [
        { kind: 'piles', piles: [
          { label: `Stock ${s.stock.length}`, back: s.stock.length > 0, move: drawing ? { t: 'draw', from: 'stock' } : null },
          { label: 'Discard', top, move: drawing && top ? { t: 'draw', from: 'discard' } : null },
        ] },
        { kind: 'melds', melds: s.melds.map((m, k) => ({ cards: m.cards, k, by: m.by, move: melding ? { t: 'layoff', m: k } : null })) },
      ],
      info: `Hand ${s.hand + 1} · to ${s.target}`,
      status, buttons,
      summary: s.phase === 'score' ? {
        title: s.last.winner == null ? 'No one went out: the stock ran dry' : `${s.names[s.last.winner]} went out!`,
        head: ['Hand', 'Total'], rows: s.scores.map((t, i) => ({ seat: i, cells: [i === s.last.winner ? `+${s.last.pts}` : s.last.left[i] ? `${s.last.left[i]} left` : '-', t] })), ready: s.ready[me],
      } : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'score') return { t: 'ready' };
    const h = s.hands[i], top = s.discard[s.discard.length - 1];
    if (s.phase === 'draw') {
      const useful = top && (s.melds.some(m => rmFits(m.cards, top)) || !rmBest([...h, top]).rest.includes(top));
      return { t: 'draw', from: useful ? 'discard' : 'stock' };
    }
    const best = rmBest(h);
    if (best.melds.length) return { t: 'meld', cs: best.melds[0] };
    for (const c of h) { const k = s.melds.findIndex(m => rmFits(m.cards, c)); if (k >= 0) return { t: 'layoff', c, m: k }; }
    const pool = h.length > 1 ? h.filter(c => c !== s.took) : h;
    // Throw the card that's worth the most and helps the least (not part of a pair or a near-run).
    const helps = c => h.filter(x => x !== c && (x[0] === c[0] || (x[1] === c[1] && Math.abs(rankOf(x) - rankOf(c)) <= 2))).length;
    return { t: 'discard', c: maxBy(pool, c => rmValue(c) - 6 * helps(c)) };
  },
};

function rmDeal(s) {
  s.dealer = (s.dealer + 1) % s.n;
  const d = shuffle(newDeck(), s.rnd), k = rmDealt(s.n);
  s.deals = (s.deals ?? 0) + 1;
  s.hands = s.names.map((_, i) => sortCards(d.splice(0, k), true));
  s.discard = [d.pop()];
  s.stock = d;
  s.melds = [];
  s.said = s.names.map(() => null);
  s.ready = s.names.map(() => false);
  s.refills = 0;
  s.turn = (s.dealer + 1) % s.n;
  s.phase = 'draw';
  s.took = s.drew = null;
}
function rmNextTurn(s) {
  s.turn = (s.turn + 1) % s.n;
  s.phase = 'draw';
  s.took = s.drew = null;
}
// The stock ran out: turn the discard pile over (keeping its top card). After 3 times the hand is called off.
function rmRefill(s) {
  if (s.discard.length < 2 || s.refills >= 3) return false;
  s.refills++;
  s.stock = shuffle(s.discard.splice(0, s.discard.length - 1), s.rnd);
  return true;
}
function rmEndHand(s, winner) {
  const left = s.hands.map(h => h.reduce((a, c) => a + rmValue(c), 0));
  const pts = winner == null ? 0 : left.reduce((a, b) => a + b, 0);
  if (winner != null) { s.scores[winner] += pts; fx(s, 'out', 'Rummy!', winner, true); }
  s.last = { winner, pts, left };
  s.turn = null;
  if (winner != null && s.scores[winner] >= s.target) {
    s.phase = 'done';
    const places = s.names.map((_, i) => i).sort((a, b) => s.scores[b] - s.scores[a]);
    s.over = { places, head: ['Points'], rows: places.map(i => ({ seat: i, cells: [s.scores[i]] })), note: `${s.names[winner]} went out to finish it.` };
  } else {
    s.phase = 'score';
    s.ready = s.names.map(() => false);
    s.auto = 30000;
  }
}

// ---------- Computer player ----------
// Every set and run that could be made from these cards.
function rmCandidates(h) {
  const out = [], byR = {};
  for (const c of h) (byR[c[0]] ??= []).push(c);
  for (const g of Object.values(byR)) {
    if (g.length >= 3) out.push(g);
    if (g.length === 4) for (let k = 0; k < 4; k++) out.push(g.filter((_, j) => j !== k));
  }
  for (const suit of SUITS) for (const aceLow of [true, false]) {
    const cs = h.filter(c => c[1] === suit).sort((a, b) => low(a, aceLow) - low(b, aceLow));
    for (let a = 0; a < cs.length; a++) for (let b = a + 2; b < cs.length; b++) {
      const run = cs.slice(a, b + 1);
      if (!run.every((c, k) => !k || low(c, aceLow) === low(run[k - 1], aceLow) + 1)) break;
      if (aceLow || run.some(c => c[0] === 'A')) out.push(run); // (the ace-high pass only adds runs up to the ace)
    }
  }
  return out;
}
// The melds that leave the least value unmelded: { melds, rest }.
function rmBest(h) {
  const cands = rmCandidates(h);
  let best = { melds: [], rest: h, dead: Infinity };
  const go = (left, melds, rest, dead) => {
    if (dead >= best.dead) return;
    if (!left.length) { best = { melds: [...melds], rest: [...rest], dead }; return; }
    const c = left[0];
    for (const m of cands) if (m.includes(c) && hasAll(left, m)) go(without(left, m), [...melds, m], rest, dead);
    go(left.slice(1), melds, [...rest, c], dead + rmValue(c));
  };
  go(h, [], [], 0);
  return best;
}
