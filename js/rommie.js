// Rommie: rummy where you keep your cards (Craig's rules, 2026-12-20). 7 cards each, or 3 (the length setting). On
// your turn draw from the stock or the top of the discard pile, then throw one. Build groups in your hand: the same
// number, or a run in one suit (ace low only). With 7 cards a group is 3 or more, and to win you show all 7 in groups
// (a 3 and a 4, or a run of 7); a setting also allows two groups and 1 loose card, or showing any time. With 3 cards a
// group can be 2, and a group of 3 wins. If the stock runs out first, the lowest loose points win. Loose cards: ace 1
// (11 if you have no group at all), pictures and tens 10, others their number. One hand is the game.
const RO_END = { full: 'All 7 in groups', loose: 'Two groups and 1 loose card', any: 'Any time (lowest points wins)' };
const roLow = c => (c[0] === 'A' ? 1 : rankOf(c)); // aces are low only

GAMES.rommie = {
  id: 'rommie', name: 'Rommie', min: 2, max: 6, bots: true,
  blurb: 'Keep your groups in hand, then show them all at once.',
  lengths: { short: '3 cards each: one group of 3 wins', standard: '7 cards each: a 3 and a 4 (or a run of 7) wins' },
  lengthLabels: ['3 cards', '7 cards'],
  options: [{ id: 'end', label: 'To win (7 cards)', choices: Object.entries(RO_END), on: 'full' }],
  rules: [
    'Everyone gets <b>7 cards</b> (or 3: pick on the setup screen). One hand is the whole game.',
    'On your turn, <b>draw</b> from the stock or take the top card of the discard pile, then <b>throw</b> one card.',
    'Build <b>groups</b> in your hand: the same number (7♣ 7♥ 7♠), or cards in a row in one suit (4♥ 5♥ 6♥). Aces are low only: A-2-3, not Q-K-A.',
    '<b>7 cards:</b> a group is 3 or more. Get all 7 into groups (a 3 and a 4, or a run of 7), then throw your last card and <b>Show</b> to win. (A setting allows two groups and 1 loose card, or showing any time.)',
    '<b>3 cards:</b> a group can be 2 cards. Get a group of 3 and Show to win.',
    'If the stock runs out first, everyone counts their <b>loose cards</b> (the ones not in a group) and the lowest wins: aces 1 (11 if you have no group at all), pictures and tens 10, the rest their number.',
    'Tap the card to throw, then Throw. To win, just tap <b>Show</b>: it works with nothing picked, with the card to throw picked, or with your winning cards picked.',
    'Already holding a winning hand when your turn starts? <b>Show</b> it straight away, without drawing.',
    'You can drag cards to arrange your hand.',
  ],
  start(names, opts) {
    const three = opts.length === 'short', rnd = opts.rnd ?? rand;
    const s = { names, n: names.length, size: three ? 3 : 7, min: three ? 2 : 3, end: three ? 'full' : opts.end ?? 'full', rnd, auto: null, deals: 1 };
    const d = shuffle(newDeck(), rnd);
    s.hands = names.map(() => sortCards(d.splice(0, s.size), true));
    s.discard = [d.pop()];
    s.stock = d;
    s.said = names.map(() => null);
    s.turn = Math.floor(rnd() * s.n);
    s.phase = 'draw';
    s.took = s.drew = null;
    return s;
  },
  waiting: s => (s.phase === 'draw' || s.phase === 'throw' ? [s.turn] : []),
  apply(s, i, m) {
    if (s.turn !== i) return false;
    if (s.phase === 'draw' && m.t === 'show') {
      if (!roHeld(s, s.hands[i])) return false;
      fx(s, 'out', 'Rommie!', i, true);
      roEnd(s, i);
      return true;
    }
    if (s.phase === 'draw' && m.t === 'draw') {
      let c;
      if (m.from === 'discard') { if (!s.discard.length) return false; c = s.took = s.discard.pop(); s.said[i] = `Took ${cardName(c)}`; }
      else { c = s.drew = s.stock.pop(); s.said[i] = 'Drew'; }
      s.hands[i] = sortCards([...s.hands[i], c], true);
      s.phase = 'throw';
      return true;
    }
    if (s.phase === 'throw' && (m.t === 'discard' || m.t === 'show')) {
      const h = s.hands[i];
      if (m.t === 'show') m = { t: 'show', c: roShowThrow(s, h, m) }; // (Show: which card goes)
      if (!h.includes(m.c) || (m.c === s.took && h.length > 1)) return false; // (not straight back where it came from)
      const rest = without(h, [m.c]);
      if (m.t === 'show' && !roCanShow(s, rest)) return false;
      s.hands[i] = rest;
      s.discard.push(m.c);
      if (m.t === 'show') { fx(s, 'out', 'Rommie!', i, true); roEnd(s, i); return true; }
      s.said[i] = `Threw ${cardName(m.c)}`;
      if (!s.stock.length) { fx(s, 'say', 'The deck ran out', null); roEnd(s, null); return true; } // nobody showed: count up
      s.turn = (i + 1) % s.n;
      s.phase = 'draw';
      s.took = s.drew = null;
      return true;
    }
    return false;
  },
  advance(s) { s.auto = null; },
  valid(t, cs, v) {
    // Show takes nothing picked, the card to throw, or the winning cards themselves.
    if (t === 'show') return v.canShow.length > 0 && (cs.length === 0 || (cs.length === 1 && v.canShow.includes(cs[0]))
      || (cs.length === v.hand.length - 1 && v.canShow.includes(v.hand.find(h => !cs.includes(h.c))?.c)));
    if (cs.length !== 1 || (cs[0] === v.took && v.hand.length > 1)) return false;
    return t === 'discard';
  },
  view(s, me) {
    const mine = s.turn === me, drawing = mine && s.phase === 'draw', throwing = mine && s.phase === 'throw', top = s.discard[s.discard.length - 1];
    const canShow = throwing ? s.hands[me].filter(c => (c !== s.took || s.hands[me].length === 1) && roCanShow(s, without(s.hands[me], [c]))) : [];
    const best = roBest(s.hands[me], s.min);
    let status = null, buttons = [];
    if (drawing) {
      status = 'Draw a card from the stock or the discard pile';
      buttons = [{ label: 'Draw', move: { t: 'draw', from: 'stock' }, primary: true }];
      if (top) buttons.push({ label: `Take ${cardName(top)}`, move: { t: 'draw', from: 'discard' } });
      if (roHeld(s, s.hands[me])) {
        status = 'You have it already: Show!';
        buttons = [{ label: 'Show', move: { t: 'show' }, primary: true }, ...buttons.map(b => ({ ...b, primary: false }))];
      }
    } else if (throwing) {
      status = canShow.length ? 'You can show! Tap Show to win' : 'Pick a card to throw';
      buttons = [{ label: 'Throw', move: { t: 'discard' }, pick: 'valid', primary: !canShow.length }];
      if (canShow.length) buttons.push({ label: 'Show', move: { t: 'show' }, pick: 'valid', primary: true });
    }
    return {
      layout: 'arc',
      seats: s.names.map((_, i) => ({ score: '', cards: s.hands[i].length, tag: s.said[i] ?? '' })),
      hand: s.hands[me].map(c => ({ c, ok: throwing, got: mine && (c === s.took || c === s.drew) })),
      handMode: 'pick',
      sortable: true,
      took: mine ? s.took : null,
      canShow,
      handNote: `${best.groups.length ? `${best.groups.length} group${best.groups.length > 1 ? 's' : ''}` : 'No group yet'} · ${best.pts} loose point${best.pts === 1 ? '' : 's'}`,
      center: [{ kind: 'piles', piles: [
        { label: `Stock ${s.stock.length}`, back: s.stock.length > 0, move: drawing ? { t: 'draw', from: 'stock' } : null },
        { label: 'Discard', top, move: drawing && top ? { t: 'draw', from: 'discard' } : null },
      ] }],
      info: `Rommie, ${s.size} cards${s.size === 7 && s.end !== 'full' ? ` · ${RO_END[s.end]}` : ''}`,
      status, buttons, summary: null,
    };
  },
  bot(s, i) {
    const h = s.hands[i], top = s.discard[s.discard.length - 1];
    if (s.phase === 'draw') {
      if (roHeld(s, h)) return { t: 'show' };
      const now = roBest(h, s.min).pts, withTop = top ? roAfterThrow(s, [...h, top], top).pts : Infinity;
      return { t: 'draw', from: withTop < now ? 'discard' : 'stock' };
    }
    const best = roAfterThrow(s, h, s.took);
    if (roCanShow(s, without(h, [best.c])) && (s.end !== 'any' || best.pts <= (s.size === 3 ? 3 : 5))) return { t: 'show', c: best.c };
    return { t: 'discard', c: best.c };
  },
};

// The groups that leave the fewest loose points: { groups, loose, pts }. min: the smallest group (3, or 2 with 3 cards).
function roBest(h, min) {
  const cands = [];
  const byR = {};
  for (const c of h) (byR[c[0]] ??= []).push(c);
  for (const g of Object.values(byR)) { // every set of min or more of a rank
    for (let mask = 1; mask < 1 << g.length; mask++) { const set = g.filter((_, k) => (mask >> k) & 1); if (set.length >= min) cands.push(set); }
  }
  for (const su of SUITS) { // every run of min or more in a suit
    const cs = h.filter(c => c[1] === su).sort((a, b) => roLow(a) - roLow(b));
    for (let a = 0; a < cs.length; a++) for (let b = a + min - 1; b < cs.length; b++) {
      const run = cs.slice(a, b + 1);
      if (!run.every((c, k) => !k || roLow(c) === roLow(run[k - 1]) + 1)) break;
      cands.push(run);
    }
  }
  let best = null;
  const score = (groups, loose) => loose.reduce((t, c) => t + (c[0] === 'A' ? (groups.length ? 1 : 11) : 'TJQK'.includes(c[0]) ? 10 : +c[0]), 0);
  const go = (left, groups, loose) => {
    if (!left.length) { const pts = score(groups, loose); if (!best || pts < best.pts || (pts === best.pts && groups.length > best.groups.length)) best = { groups: [...groups], loose: [...loose], pts }; return; }
    const c = left[0];
    for (const g of cands) if (g.includes(c) && hasAll(left, g)) go(without(left, g), [...groups, g], loose);
    go(left.slice(1), groups, [...loose, c]);
  };
  go(h, [], []);
  return best;
}
// Can these cards (after the throw) be shown? 3 cards: one group of 3. 7 cards: by the house rule.
function roCanShow(s, cs) {
  const b = roBest(cs, s.min);
  if (s.end === 'any' && s.size === 7) return true;
  if (!b.loose.length) return s.size === 7 || b.groups.length === 1; // (with 3 cards: a group of 3, not a pair and a 1)
  return s.size === 7 && s.end === 'loose' && b.loose.length === 1 && b.groups.length >= 2;
}
// A winning hand before drawing? (Not where anyone may show anything, any time: that still takes a turn.)
const roHeld = (s, h) => !(s.end === 'any' && s.size === 7) && roCanShow(s, h);
// The card Show throws: the one picked; the one left out of the winning cards picked; or, with nothing picked, the best.
function roShowThrow(s, h, m) {
  if (m.cs?.length === h.length - 1) return h.find(c => !m.cs.includes(c));
  if (m.c != null) return m.c;
  const can = h.filter(c => (c !== s.took || h.length === 1) && roCanShow(s, without(h, [c])));
  return can.sort((a, b) => roBest(without(h, [a]), s.min).pts - roBest(without(h, [b]), s.min).pts)[0];
}
// The best card to throw (never the one just taken from the pile): { c, pts } of what's left.
function roAfterThrow(s, h, keep) {
  let best = null;
  for (const c of new Set(h)) {
    if (c === keep && h.length > 1) continue;
    const pts = roBest(without(h, [c]), s.min).pts, v = c[0] === 'A' ? 11 : 'TJQK'.includes(c[0]) ? 10 : +c[0];
    if (!best || pts < best.pts || (pts === best.pts && v > best.v)) best = { c, pts, v };
  }
  return best;
}
// The end: whoever showed wins (or, showing any time or the deck run out, the lowest loose points).
function roEnd(s, shower) {
  const res = s.hands.map(h => roBest(h, s.min));
  const pts = res.map(r => r.pts);
  const lowestWins = shower == null || (s.end === 'any' && s.size === 7);
  const places = s.names.map((_, i) => i).sort((a, b) => (lowestWins ? 0 : (b === shower) - (a === shower)) || pts[a] - pts[b] || (a === shower ? -1 : b === shower ? 1 : 0));
  const w = places[0], groups = res[w].groups.map(g => g.map(cardName).join(' ')).join(' · ');
  s.phase = 'done';
  s.turn = null;
  s.over = {
    places, head: ['Loose points'], rows: places.map(i => ({ seat: i, cells: [pts[i]] })),
    note: `${shower != null ? `${s.names[shower]} showed.` : 'The deck ran out.'} ${s.names[w]}'s hand: ${groups || 'no groups'}${res[w].loose.length ? ` + ${res[w].loose.map(cardName).join(' ')}` : ''}`,
  };
}
