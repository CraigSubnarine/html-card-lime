// Spades: 4 players, partners opposite (seats 0 and 2 against 1 and 3), 13 cards each. Everyone bids how many tricks
// they'll take (Nil: none at all); spades are always trumps and can't be led until one has been played. A team that
// makes its bid scores 10 a trick bid plus 1 for each extra (a "bag"); ten bags cost 100. Missing the bid costs 10 a
// trick. Nil: +100 if it holds, -100 if not. Play goes clockwise.
GAMES.spades = {
  id: 'spades', name: 'Spades', min: 4, max: 4, bots: true, teams: true,
  blurb: 'Partners bid their tricks. Spades are always trumps.',
  lengths: { short: 'First team to 250', standard: 'First team to 500' },
  options: [{ id: 'blindNil', label: 'Blind Nil (when 100 behind: bid Nil before looking, for 200)', on: false }],
  rules: [
    'Four players in two teams: your partner sits opposite. 13 cards each.',
    'Everyone <b>bids</b> the number of tricks they think they\'ll take. Your bid and your partner\'s add up to your team\'s contract. Bid <b>Nil</b> to say you\'ll take none.',
    'The player after the dealer leads. Follow suit if you can; if you can\'t, play anything. <b>Spades are trumps</b>: the highest spade wins, or else the highest card of the suit led.',
    'Spades can\'t be led until one has been played on another suit (unless you have only spades).',
    'Make your contract: 10 points a trick bid, plus 1 for each extra trick (a <b>bag</b>). Every 10 bags cost 100. Miss it: lose 10 a trick bid.',
    '<b>Nil:</b> +100 if you take no tricks, -100 if you take any. Your partner\'s bid stands on its own.',
    '<b>Blind Nil</b> (a house rule): when your team is 100 or more behind, you can bid Nil before you look at your cards. +200 if it holds, -200 if not.',
  ],
  start(names, opts) {
    const s = { names, target: opts.length === 'short' ? 250 : 500, scores: [0, 0], bags: [0, 0], dealer: 3, hand: 0, rnd: opts.rnd ?? rand, auto: null, blindNil: opts.blindNil ?? false };
    spDeal(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'bid' || s.phase === 'play') return [s.turn];
    if (s.phase === 'score') return [0, 1, 2, 3].filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'bid' && m.t === 'look' && s.turn === i && !s.looked[i]) { s.looked[i] = true; return true; }
    if (s.phase === 'bid' && m.t === 'bid' && s.turn === i) {
      const n = Math.floor(m.n);
      if (!(n >= 0 && n <= 13) || (m.blind ? s.looked[i] || n : !s.looked[i])) return false; // blind: Nil, before looking
      if (m.blind) { s.blind[i] = true; s.looked[i] = true; fx(s, 'say', 'Blind Nil!', i, true); }
      s.bids[i] = n;
      s.turn = (i + 1) % 4;
      if (s.bids.every(b => b != null)) s.phase = 'play';
      return true;
    }
    if (s.phase === 'play' && m.t === 'play') {
      if (s.turn !== i || !spLegal(s, i).includes(m.c)) return false;
      s.hands[i] = without(s.hands[i], [m.c]);
      s.trick.push({ s: i, c: m.c });
      if (m.c[1] === 'S' && !s.broken) fx(s, 'say', 'Spades broken!', i);
      if (m.c[1] === 'S') s.broken = true;
      if (s.trick.length < 4) s.turn = (i + 1) % 4;
      else { s.phase = 'collect'; s.winner = trickWinner(s.trick, 'S'); s.auto = 1100; }
      return true;
    }
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; s.hand++; spDeal(s); }
      return true;
    }
    return false;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'collect') {
      s.took[s.winner]++;
      s.trick = [];
      s.turn = s.winner;
      s.phase = 'play';
      if (!s.hands[0].length) spEndHand(s);
    } else if (s.phase === 'score') { s.ready.fill(true); s.hand++; spDeal(s); }
  },
  view(s, me) {
    const us = me % 2, legal = s.phase === 'play' && s.turn === me ? spLegal(s, me) : [];
    let status = null, buttons = [];
    let bidding = null;
    if (s.phase === 'bid' && s.turn === me && !s.looked[me]) {
      status = 'You\'re 100 behind: Blind Nil, or look at your cards?';
      buttons = [{ label: 'Blind Nil', move: { t: 'bid', n: 0, blind: true } }, { label: 'Look at my cards', move: { t: 'look' }, primary: true }];
    } else if (s.phase === 'bid' && s.turn === me) { // the bid picker: - and + round a number, then Bid (or Nil)
      status = `Bid your tricks${s.bids[(me + 2) % 4] != null ? ` (partner bid ${spBidText(s.bids[(me + 2) % 4])})` : ''}`;
      bidding = { suggest: Math.max(1, spGuess(s.hands[me])), max: 13 };
    } else if (s.phase === 'collect') status = `${s.names[s.winner]} takes the trick`;
    else if (s.phase === 'play' && s.turn === me) status = !s.trick.length && !s.broken ? 'Your lead (no spades yet)' : 'Your turn';
    const contract = t => [t, t + 2].reduce((a, i) => a + (s.bids[i] || 0), 0), won = t => s.took[t] + s.took[t + 2];
    return {
      layout: 'ring',
      seats: [0, 1, 2, 3].map(i => ({
        team: i % 2, cards: s.hands[i].length, dealer: i === s.dealer,
        sub: s.bids[i] == null ? '' : s.phase !== 'bid' && s.bids[i] ? `Took ${s.took[i]} of ${s.bids[i]}` : `${s.blind[i] ? 'Blind Nil' : `Bid ${spBidText(s.bids[i])}`}${s.took[i] ? ` · took ${s.took[i]}` : ''}`, tag: i % 2 === us && i !== me ? 'Partner' : '',
      })),
      hand: s.looked[me] ? s.hands[me].map(c => ({ c, ok: legal.includes(c) })) : s.hands[me].map((_, k) => ({ c: `?${k}`, ok: false })), // (face down until you look)
      handMode: 'play',
      bidding,
      center: [{ kind: 'trick', cards: s.trick.map(t => ({ c: t.c, seat: t.s })), winner: s.phase === 'collect' ? s.winner : null }],
      info: `Us ${s.scores[us]} (${s.bags[us]} bags), them ${s.scores[1 - us]} · to ${s.target}${s.phase !== 'bid' ? ` · Tricks ${won(us)}/${contract(us)}` : ''}${s.broken ? ' · ♠ broken' : ''}`,
      status, buttons,
      summary: s.phase === 'score' ? {
        title: `End of hand ${s.hand + 1}`, head: ['Bid', 'Took', 'Hand', 'Total'],
        rows: [us, 1 - us].map(t => ({ seat: t === us ? me : (me + 1) % 4, name: t === us ? `You & ${s.names[(me + 2) % 4]}` : `${s.names[t]} & ${s.names[t + 2]}`, cells: [`${spBidText(s.bids[t])}+${spBidText(s.bids[t + 2])}`, s.took[t] + s.took[t + 2], (s.last.pts[t] > 0 ? '+' : '') + s.last.pts[t], s.scores[t]] })),
        note: s.last.notes.join(' · '), ready: s.ready[me],
      } : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'score') return { t: 'ready' };
    if (s.phase === 'bid' && !s.looked[i]) return spBehind(s, i) >= 200 && Math.random() < 0.3 ? { t: 'bid', n: 0, blind: true } : { t: 'look' };
    if (s.phase === 'bid') {
      const guess = spGuess(s.hands[i]), partnerNil = s.bids[(i + 2) % 4] === 0;
      const nil = !partnerNil && guess <= 1 && !s.hands[i].some(c => (c[1] === 'S' && rankOf(c) >= 11) || c[0] === 'A' || c[0] === 'K');
      return { t: 'bid', n: nil ? 0 : Math.max(1, guess) };
    }
    return { t: 'play', c: spBotPlay(s, i) };
  },
};

const spBidText = n => (n === 0 ? 'Nil' : n == null ? '?' : String(n));
const spBehind = (s, i) => s.scores[1 - (i % 2)] - s.scores[i % 2];
function spDeal(s) {
  s.dealer = (s.dealer + 1) % 4;
  const d = shuffle(newDeck(), s.rnd);
  s.deals = (s.deals ?? 0) + 1;
  s.hands = [0, 1, 2, 3].map(i => sortCards(d.slice(i * 13, i * 13 + 13)));
  s.bids = [null, null, null, null];
  s.blind = [false, false, false, false];
  s.looked = [0, 1, 2, 3].map(i => !s.blindNil || spBehind(s, i) < 100); // Blind Nil: cards stay face down until you choose
  s.took = [0, 0, 0, 0];
  s.trick = [];
  s.broken = false;
  s.ready = [false, false, false, false];
  s.turn = (s.dealer + 1) % 4;
  s.phase = 'bid';
}
function spLegal(s, i) {
  const h = s.hands[i];
  if (!s.trick.length) { const plain = h.filter(c => c[1] !== 'S'); return s.broken || !plain.length ? h : plain; }
  const follow = h.filter(c => c[1] === s.trick[0].c[1]);
  return follow.length ? follow : h;
}
function spEndHand(s) {
  const pts = [0, 0], notes = [];
  for (const t of [0, 1]) {
    const seats = [t, t + 2];
    let bags = 0;
    for (const i of seats) if (s.bids[i] === 0) { // nil: its tricks don't help the partner, and count as bags
      pts[t] += (s.took[i] ? -100 : 100) * (s.blind[i] ? 2 : 1);
      bags += s.took[i];
      notes.push(`${s.names[i]}'s Nil ${s.took[i] ? 'failed' : 'held'}`);
      fx(s, 'nil', s.took[i] ? 'Nil failed' : 'Nil made!', i, !s.took[i]);
    }
    const bid = seats.reduce((a, i) => a + (s.bids[i] || 0), 0), took = seats.reduce((a, i) => a + (s.bids[i] ? s.took[i] : 0), 0);
    if (bid) {
      if (took >= bid) { pts[t] += 10 * bid + (took - bid); bags += took - bid; }
      else pts[t] -= 10 * bid;
    }
    s.bags[t] += bags;
    if (s.bags[t] >= 10) { s.bags[t] -= 10; pts[t] -= 100; notes.push(`${s.names[t]} & ${s.names[t + 2]}: 10 bags, -100`); }
    s.scores[t] += pts[t];
  }
  s.last = { pts, notes };
  const top = Math.max(...s.scores);
  if (top >= s.target && s.scores[0] !== s.scores[1]) {
    const w = s.scores[0] > s.scores[1] ? 0 : 1;
    s.phase = 'done';
    s.over = { places: [w, w + 2, 1 - w, 3 - w], won: [w, w + 2], head: ['Points', 'Bags'], rows: [w, 1 - w].map(t => ({ seat: t, name: `${s.names[t]} & ${s.names[t + 2]}`, cells: [s.scores[t], s.bags[t]] })), note: notes.join(' · ') };
  } else {
    s.phase = 'score';
    s.ready.fill(false);
    s.auto = 30000;
  }
}

// ---------- Computer player ----------
// About how many tricks a hand takes: side aces and guarded kings, high spades, and spade length.
function spGuess(h) {
  const by = su => h.filter(c => c[1] === su), spades = by('S');
  let n = 0;
  for (const su of 'HCD') {
    const cs = by(su), has = r => cs.some(c => c[0] === r);
    if (has('A')) n += cs.length <= 5 ? 1 : 0.7;
    if (has('K') && cs.length >= 2 && cs.length <= 5) n += 0.75;
    if (has('Q') && cs.length >= 3 && cs.length <= 4) n += 0.3;
    if (cs.length <= 1 && spades.length >= 3) n += cs.length ? 0.4 : 0.7; // short suits let spades trump in
  }
  for (const c of spades) { const r = rankOf(c); if (r === 14) n += 1; else if (r === 13 && spades.length >= 2) n += 0.9; else if (r === 12 && spades.length >= 3) n += 0.6; }
  n += Math.max(0, spades.length - 3) * 0.8;
  return Math.round(n);
}
function spBotPlay(s, i) {
  const legal = spLegal(s, i);
  if (legal.length === 1) return legal[0];
  const t = i % 2, nil = s.bids[i] === 0, need = [t, t + 2].reduce((a, k) => a + (s.bids[k] || 0) - (s.bids[k] ? s.took[k] : 0), 0);
  const isS = c => c[1] === 'S';
  if (!s.trick.length) {
    if (nil) return minBy(legal, rankOf);
    const aces = legal.filter(c => c[0] === 'A' && !isS(c));
    if (need > 0 && aces.length) return aces[0];
    return minBy(legal, c => rankOf(c) + (isS(c) ? 20 : 0));
  }
  const w = trickWinner(s.trick, 'S'), best = s.trick.find(x => x.s === w).c, led = s.trick[0].c[1];
  const beats = c => (isS(c) ? !isS(best) || rankOf(c) > rankOf(best) : !isS(best) && c[1] === led && rankOf(c) > rankOf(best));
  const losers = legal.filter(c => !beats(c)), winners = legal.filter(beats);
  if (nil) return losers.length ? maxBy(losers, c => rankOf(c) + (isS(c) ? 15 : 0)) : minBy(legal, rankOf); // duck as high as is safe
  const partnerNil = s.bids[(i + 2) % 4] === 0;
  const partnerHas = w % 2 === t && !(partnerNil && w === (i + 2) % 4);
  if (partnerHas && (s.trick.length === 3 || rankOf(best) >= 13 || isS(best))) return minBy(legal, c => rankOf(c) + (isS(c) ? 20 : 0));
  if (winners.length && (need > 0 || (partnerNil && w === (i + 2) % 4))) return minBy(winners, c => rankOf(c) + (isS(c) ? 20 : 0));
  return minBy(losers.length ? losers : legal, c => rankOf(c) + (isS(c) ? 20 : 0)); // made it: no bags
}
