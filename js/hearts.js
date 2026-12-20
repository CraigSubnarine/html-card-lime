// Hearts: 4 players, 13 cards each. Pass 3 cards (left, right, across, then keep), then 13 tricks. Each heart taken
// costs 1 point and the queen of spades 13; take all 26 and you "shoot the moon" (everyone else gets 26). When someone
// reaches the target, the lowest score wins. Seats go clockwise, so "left" is the next seat.
const H_PASS = [1, 3, 2, 0]; // seat offset to pass to, by hand number: left, right, across, keep
const H_DIR = { 1: 'left', 2: 'across', 3: 'right' };
const hPoints = c => (c[1] === 'H' ? 1 : c === 'QS' ? 13 : 0);
const sum = a => a.reduce((x, y) => x + y, 0);

GAMES.hearts = {
  id: 'hearts', name: 'Hearts', min: 4, max: 4, bots: true,
  blurb: 'Dodge the hearts and the Queen of Spades. Lowest score wins.',
  lengths: { short: 'To 50', standard: 'To 100' },
  rules: [
    'Four players, 13 cards each. Lowest score wins once someone reaches the target.',
    'Before each hand, pick 3 cards to pass (left, then right, then across; every fourth hand you keep them).',
    'Whoever has the <b>2♣</b> leads it. Follow suit if you can; if you can\'t, play anything. The highest card of the suit led takes the trick.',
    'Each heart you take is <b>1 point</b>, the <b>Queen of Spades 13</b>. No points can be played on the first trick.',
    'You can\'t lead hearts until one has been played (unless you have nothing else).',
    '<b>Shoot the moon:</b> take every heart and the Queen, and everyone else gets 26 instead of you.',
  ],
  start(names, opts) {
    const s = { names, target: opts.length === 'short' ? 50 : 100, scores: [0, 0, 0, 0], hand: 0, rnd: opts.rnd ?? rand, auto: null };
    hDeal(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'pass') return [0, 1, 2, 3].filter(i => !s.passed[i]);
    if (s.phase === 'play') return [s.turn];
    if (s.phase === 'score') return [0, 1, 2, 3].filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'pass' && m.t === 'pass') {
      const cs = [...new Set(m.cs ?? [])];
      if (cs.length !== 3 || !hasAll(s.hands[i], cs) || s.passed[i]) return false;
      s.passed[i] = cs;
      if (s.passed.every(Boolean)) {
        for (let k = 0; k < 4; k++) s.hands[k] = without(s.hands[k], s.passed[k]);
        for (let k = 0; k < 4; k++) { const to = (k + s.pass) % 4; s.got[to] = s.passed[k]; s.hands[to] = sortCards([...s.hands[to], ...s.passed[k]]); }
        hStartPlay(s);
      }
      return true;
    }
    if (s.phase === 'play' && m.t === 'play') {
      if (s.turn !== i || !hLegal(s, i).includes(m.c)) return false;
      s.hands[i] = without(s.hands[i], [m.c]);
      s.trick.push({ s: i, c: m.c });
      if (m.c[1] === 'H' && !s.broken) fx(s, 'say', 'Hearts broken!', i);
      if (m.c === 'QS') fx(s, 'queen', 'The Queen!', i, true);
      if (m.c[1] === 'H') s.broken = true;
      s.got[i] = [];
      if (s.trick.length < 4) s.turn = (i + 1) % 4;
      else { s.phase = 'collect'; s.winner = trickWinner(s.trick); s.auto = 1100; }
      return true;
    }
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; s.hand++; hDeal(s); }
      return true;
    }
    return false;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'collect') {
      const w = s.winner;
      s.taken[w].push(...s.trick.map(t => t.c));
      s.trick = [];
      s.first = false;
      s.turn = w;
      s.phase = 'play';
      if (!s.hands[0].length) hEndHand(s);
    } else if (s.phase === 'score') { s.ready.fill(true); s.hand++; hDeal(s); }
  },
  view(s, me) {
    const legal = s.phase === 'play' && s.turn === me ? hLegal(s, me) : [];
    const picking = s.phase === 'pass' && !s.passed[me];
    const pts = i => sum(s.taken[i].map(hPoints));
    let status = null;
    if (s.phase === 'pass') status = picking ? `Pick 3 cards to pass ${H_DIR[s.pass]}` : 'Waiting for the others to pass...';
    else if (s.phase === 'collect') status = `${s.names[s.winner]} takes the trick`;
    else if (s.turn === me) status = s.first && !s.trick.length ? 'Lead the 2♣' : !s.trick.length ? (s.broken ? 'Your lead' : 'Your lead (no hearts yet)') : 'Your turn';
    return {
      layout: 'ring',
      seats: s.scores.map((score, i) => ({ score: `${score} pts`, sub: pts(i) ? `+${pts(i)} this hand` : '', cards: s.hands[i].length, tag: s.phase === 'pass' && s.passed[i] ? 'Passed' : '' })),
      hand: s.hands[me].map(c => ({ c, ok: legal.includes(c), got: s.got[me].includes(c) })),
      handMode: picking ? 'pick' : 'play',
      center: [{ kind: 'trick', cards: s.trick.map(t => ({ c: t.c, seat: t.s })), winner: s.phase === 'collect' ? s.winner : null }],
      info: `Hand ${s.hand + 1} · to ${s.target}${s.broken ? ' · ♥ broken' : ''}`,
      status,
      buttons: picking ? [{ label: `Pass ${H_DIR[s.pass]}`, move: { t: 'pass' }, pick: 3, primary: true }] : [],
      summary: s.phase === 'score' ? {
        title: s.last.moon != null ? `${s.names[s.last.moon]} shot the moon!` : `End of hand ${s.hand + 1}`,
        head: ['Hand', 'Total'], rows: s.scores.map((t, i) => ({ seat: i, cells: [`+${s.last.pts[i]}`, t] })), ready: s.ready[me],
      } : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'pass') return { t: 'pass', cs: hPassPick(s.hands[i]) };
    if (s.phase === 'score') return { t: 'ready' };
    return { t: 'play', c: hPlayPick(s, i) };
  },
};

function hDeal(s) {
  const d = shuffle(newDeck(), s.rnd);
  s.deals = (s.deals ?? 0) + 1;
  s.hands = [0, 1, 2, 3].map(i => sortCards(d.slice(i * 13, i * 13 + 13)));
  s.pass = H_PASS[s.hand % 4];
  s.passed = s.pass ? [null, null, null, null] : [1, 1, 1, 1];
  s.got = [[], [], [], []];
  s.taken = [[], [], [], []];
  s.trick = [];
  s.ready = [false, false, false, false];
  s.broken = false;
  s.phase = 'pass';
  if (!s.pass) hStartPlay(s);
}
function hStartPlay(s) {
  s.phase = 'play';
  s.first = true;
  s.turn = s.hands.findIndex(h => h.includes('2C'));
}
function hEndHand(s) {
  const pts = s.taken.map(t => sum(t.map(hPoints)));
  const moon = pts.indexOf(26);
  const add = moon >= 0 ? pts.map((_, i) => (i === moon ? 0 : 26)) : pts;
  add.forEach((p, i) => { s.scores[i] += p; });
  s.last = { pts: add, moon: moon >= 0 ? moon : null };
  if (moon >= 0) fx(s, 'moon', 'Shot the moon!', moon, true);
  if (Math.max(...s.scores) >= s.target) {
    const places = [0, 1, 2, 3].sort((a, b) => s.scores[a] - s.scores[b]);
    s.phase = 'done';
    s.over = { places, head: ['Points'], rows: places.map(i => ({ seat: i, cells: [s.scores[i]] })), note: s.last.moon != null ? `${s.names[s.last.moon]} shot the moon on the last hand.` : '' };
  } else {
    s.phase = 'score';
    s.ready.fill(false);
    s.auto = 30000; // online, nobody waits forever on someone who wandered off
  }
}
function hLegal(s, i) {
  const h = s.hands[i];
  if (!s.trick.length) {
    if (s.first) return h.includes('2C') ? ['2C'] : h;
    const plain = h.filter(c => c[1] !== 'H');
    return s.broken || !plain.length ? h : plain;
  }
  const follow = h.filter(c => c[1] === s.trick[0].c[1]);
  if (follow.length) return follow;
  if (s.first) { const safe = h.filter(c => !hPoints(c)); if (safe.length) return safe; }
  return h;
}

// ---------- Computer player ----------
const minBy = (a, f) => a.reduce((x, y) => (f(y) < f(x) ? y : x));
const maxBy = (a, f) => a.reduce((x, y) => (f(y) > f(x) ? y : x));
// Pass the danger: the queen and her big brothers, high hearts, then high cards in short suits.
function hPassPick(h) {
  const count = s => h.filter(c => c[1] === s).length;
  const danger = c => (c === 'QS' ? 100 : c[1] === 'S' && rankOf(c) > 12 ? 90 : c[1] === 'S' ? rankOf(c) - 10 : c[1] === 'H' ? 20 + rankOf(c) : rankOf(c) + (count(c[1]) <= 3 ? 8 : 0));
  return [...h].sort((a, b) => danger(b) - danger(a)).slice(0, 3);
}
function hPlayPick(s, i) {
  const legal = hLegal(s, i);
  if (legal.length === 1) return legal[0];
  const qsOut = !s.taken.some(t => t.includes('QS')) && !s.trick.some(t => t.c === 'QS') && !s.hands[i].includes('QS');
  if (!s.trick.length) { // lead low, away from hearts, and keep high spades home while the queen is out
    return minBy(legal, c => rankOf(c) + (c[1] === 'H' ? 6 : 0) + (c[1] === 'S' && rankOf(c) >= 12 && qsOut ? 20 : 0) + (c === 'QS' ? 30 : 0));
  }
  const suit = s.trick[0].c[1];
  if (legal[0][1] === suit) { // following: duck under the winning card with the highest card that still loses
    const top = Math.max(...s.trick.filter(t => t.c[1] === suit).map(t => rankOf(t.c)));
    const under = legal.filter(c => rankOf(c) < top);
    if (under.length) return maxBy(under, rankOf);
    const safe = legal.filter(c => c !== 'QS');
    const pool = safe.length ? safe : legal;
    const clean = !s.trick.some(t => hPoints(t.c));
    return (s.trick.length === 3 && clean) || s.first ? maxBy(pool, rankOf) : minBy(pool, rankOf); // taking it anyway: shed a high card
  }
  if (legal.includes('QS')) return 'QS'; // can't follow: dump the worst
  const bigSpade = legal.filter(c => c[1] === 'S' && rankOf(c) > 12);
  if (bigSpade.length && qsOut) return maxBy(bigSpade, rankOf);
  const hearts = legal.filter(c => c[1] === 'H');
  return maxBy(hearts.length ? hearts : legal, rankOf);
}
