// President: be first to shed your cards. The whole pack is dealt out. 3 is low and 2 high (jokers above that, as a
// house rule). Lead a single, a pair, a triple or four of a kind; each player in turn beats it with as many cards of a
// higher rank, or passes. When everyone else has passed, the pile clears and the last to play leads again. The first
// out is President, then Vice-President, ... Vice-Scum, and the last is Scum. Next hand the Scum hands their 2 best
// cards to the President for any 2 back, and the Vice-Scum swaps 1 with the Vice-President; the Scum leads.
// House rules: a 2 clears the pile; four of a kind is a revolution (the order flips); two jokers on top.
// Winning (a setting): most points after the hands (President n-1 ... Scum 0), or first to be President 3 times.
const PR_ORDER = '3456789TJQKA2';
const prRankOf = (c, rev) => (isJoker(c) ? 13 : rev ? 12 - PR_ORDER.indexOf(c[0]) : PR_ORDER.indexOf(c[0]));
const PR_COUNT = ['', 'a single', 'a pair', 'a triple', 'four of a kind'];
const prNth = n => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

GAMES.president = {
  id: 'president', name: 'President', min: 3, max: 10, bots: true,
  blurb: 'Shed your cards first. Be President, not Scum.',
  lengths: { short: '5 hands (or President twice)', standard: '10 hands (or President 3 times)' },
  options: [
    { id: 'win', label: 'To win', choices: [['points', 'Most points after the hands'], ['titles', 'First to be President 3 times (twice in a short game)']], on: 'points' },
    { id: 'twoClears', label: 'A 2 clears the pile', on: false },
    { id: 'revolution', label: 'Revolution: four of a kind flips the order', on: false },
    { id: 'jokers', label: 'Jokers on top', on: false },
  ],
  rules: [
    'The whole pack is dealt out. Be the first to get rid of your cards. <b>3 is lowest, 2 highest</b>.',
    'The leader plays a single, a pair, a triple or four of a kind. Each player in turn must beat it: <b>as many cards, of a higher rank</b>. Or <b>pass</b>.',
    'When everyone else has passed, the pile clears and whoever played last leads again.',
    'First out is <b>President</b>, then Vice-President; second last is Vice-Scum, and last is <b>Scum</b>.',
    'Next hand the Scum gives their 2 best cards to the President and gets any 2 back; the Vice-Scum swaps 1 with the Vice-President. The Scum leads.',
    'House rules (on the setup screen): a 2 clears the pile; four of a kind is a <b>revolution</b> that flips the order (3s become highest); two <b>jokers</b> that beat everything.',
    'Win by points (President gets the most, Scum none) after a set number of hands, or by being President 3 times first.',
  ],
  start(names, opts) {
    const short = opts.length === 'short', o = Object.fromEntries(this.options.map(x => [x.id, opts[x.id] ?? x.on]));
    const s = { names, n: names.length, o, rnd: opts.rnd ?? rand, auto: null, hand: 0, total: short ? 5 : 10, toWin: short ? 2 : 3, points: names.map(() => 0), pres: names.map(() => 0), order: null };
    prDeal(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'swap') return s.givers.filter(g => !g.done).map(g => g.seat);
    if (s.phase === 'play') return [s.turn];
    if (s.phase === 'score') return s.names.map((_, i) => i).filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'swap' && m.t === 'give') {
      const g = s.givers.find(x => x.seat === i && !x.done), cs = [...new Set(m.cs ?? [])];
      if (!g || cs.length !== g.n || !hasAll(s.hands[i], cs)) return false;
      s.hands[i] = prSort(s, without(s.hands[i], cs));
      s.hands[g.to] = prSort(s, [...s.hands[g.to], ...cs]);
      s.got[g.to] = cs;
      g.done = true;
      s.said[i] = `Gave ${cs.length}`;
      if (s.givers.every(x => x.done)) s.phase = 'play';
      return true;
    }
    if (s.phase === 'play' && s.turn === i && m.t === 'lay') {
      const cs = [...new Set(m.cs ?? [])];
      if (!hasAll(s.hands[i], cs) || !prCanLay(cs, s.top, s.rev)) return false;
      s.hands[i] = without(s.hands[i], cs);
      s.played.push(...cs);
      s.top = { cs: prSort(s, cs), by: i, rank: prRankOf(cs[0], s.rev) };
      s.lastBy = i;
      s.passers = [];
      s.said[i] = cs.length > 1 ? `${PR_COUNT[cs.length]}` : 'Played';
      s.got[i] = [];
      let clear = false;
      if (s.o.revolution && cs.length === 4) { s.rev = !s.rev; s.hands = s.hands.map(h => prSort(s, h)); s.top.rank = prRankOf(cs[0], s.rev); fx(s, 'rev', 'Revolution!', i, true); }
      if (s.o.twoClears && !s.rev && cs[0][0] === '2') { clear = true; fx(s, 'say', '2 clears it!', i); }
      if (!s.hands[i].length) prOut(s, i);
      if (prActive(s).length <= 1) return prEndHand(s), true;
      if (clear) { s.phase = 'clear'; s.auto = 900; s.next = s.hands[i].length ? i : prNext(s, i); return true; }
      s.turn = prNext(s, i);
      return true;
    }
    if (s.phase === 'play' && s.turn === i && m.t === 'pass') {
      if (!s.top) return false; // (the leader must play)
      s.passers.push(i);
      s.said[i] = 'Pass';
      if (prActive(s).filter(k => k !== s.lastBy).every(k => s.passers.includes(k))) { // everyone else passed: the pile clears
        s.phase = 'clear';
        s.auto = 900;
        s.next = s.hands[s.lastBy].length ? s.lastBy : prNext(s, s.lastBy);
      } else s.turn = prNext(s, i);
      return true;
    }
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; prDeal(s); }
      return true;
    }
    return false;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'clear') { s.top = null; s.passers = []; s.said = s.said.map(x => (x === 'Pass' ? null : x)); s.turn = s.next; s.phase = 'play'; }
    else if (s.phase === 'score') { s.ready.fill(true); prDeal(s); }
  },
  valid: (t, cs, v) => (t === 'lay' ? prCanLay(cs, v.top, v.rev) : false),
  view(s, me) {
    const mine = s.phase === 'play' && s.turn === me, giving = s.phase === 'swap' && s.givers.find(g => g.seat === me && !g.done);
    const title = k => s.titles?.[k] ?? '';
    let status = null, buttons = [];
    if (giving) {
      status = `You're ${title(me)}: pick ${giving.n} card${giving.n > 1 ? 's' : ''} to give back`;
      buttons = [{ label: `Give ${giving.n}`, move: { t: 'give' }, pick: giving.n, primary: true }];
    } else if (s.phase === 'swap') status = 'Swapping cards...';
    else if (mine) {
      status = s.top ? `Beat ${PR_COUNT[s.top.cs.length]} with ${s.top.cs.length > 1 ? `${s.top.cs.length} higher cards` : 'a higher card'}, or pass` : 'Your lead: a single, pair, triple or four of a kind';
      buttons = [{ label: 'Play', move: { t: 'lay' }, pick: 'valid', primary: true }];
      if (s.top) buttons.push({ label: 'Pass', move: { t: 'pass' } });
    } else if (s.phase === 'clear') status = 'The pile clears';
    const ok = c => !mine || prCanJoin(s, me, c);
    return {
      layout: 'arc',
      seats: s.names.map((_, i) => ({
        score: s.o.win === 'titles' ? `President ×${s.pres[i]}` : `${s.points[i]} pts`, cards: s.hands[i].length,
        sub: s.out.includes(i) ? `Out ${prNth(s.out.indexOf(i) + 1)}` : title(i), tag: s.said[i] ?? '', dim: !s.hands[i].length,
      })),
      hand: s.hands[me].map(c => ({ c, ok: ok(c), got: s.got[me].includes(c) })),
      handMode: giving || mine ? 'pick' : 'none',
      dim: mine, // cards that can't be part of a play show dimmed
      top: s.top ? { cs: s.top.cs, rank: s.top.rank } : null, rev: !!s.rev,
      center: [{ kind: 'board', cards: s.top?.cs ?? [], slots: s.top?.cs.length ?? 0, pot: s.top ? `${s.names[s.top.by]}: ${PR_COUNT[s.top.cs.length]}` : s.phase === 'swap' ? '' : 'A new lead' }],
      info: `Hand ${s.hand}${s.o.win === 'titles' ? ` · first to be President ${s.toWin} times` : ` of ${s.total}`}${s.rev ? ' · REVOLUTION: 3s high' : ''}`,
      handNote: title(me) ? `You're ${title(me)}` : '',
      status, buttons,
      summary: s.phase === 'score' ? {
        title: `${s.names[s.order[0]]} is President!`, head: ['Title', s.o.win === 'titles' ? 'Times Pres.' : 'Points'],
        rows: s.order.map(i => ({ seat: i, cells: [s.titles[i], s.o.win === 'titles' ? s.pres[i] : s.points[i]] })), ready: s.ready[me],
      } : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'score') return { t: 'ready' };
    if (s.phase === 'swap') return { t: 'give', cs: s.hands[i].slice(0, s.givers.find(g => g.seat === i && !g.done).n) }; // the lowest
    return prBot(s, i);
  },
};

const prSort = (s, cs) => [...cs].sort((a, b) => prRankOf(a, s.rev) - prRankOf(b, s.rev) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
const prActive = s => s.names.map((_, i) => i).filter(i => s.hands[i].length);
const prNext = (s, i) => { for (let k = 1; k <= s.n; k++) { const j = (i + k) % s.n; if (s.hands[j].length) return j; } return i; };
// A legal play: 1-4 cards of one rank (jokers only with jokers), beating what's on the pile.
function prCanLay(cs, top, rev) {
  if (!cs.length || cs.length > 4 || !cs.every(c => isJoker(c) === isJoker(cs[0]) && (isJoker(c) || c[0] === cs[0][0]))) return false;
  return !top || (cs.length === top.cs.length && prRankOf(cs[0], rev) > top.rank);
}
// Could this card be part of a play now? (So the others can be dimmed.)
function prCanJoin(s, i, c) {
  const same = s.hands[i].filter(x => (isJoker(x) ? isJoker(c) : x[0] === c[0]));
  return !s.top || (same.length >= s.top.cs.length && prRankOf(c, s.rev) > s.top.rank);
}
function prDeal(s) {
  s.hand++;
  s.deals = (s.deals ?? 0) + 1;
  const d = shuffle([...newDeck(), ...(s.o.jokers ? ['*1', '*2'] : [])], s.rnd);
  s.rev = false;
  s.hands = s.names.map(() => []);
  d.forEach((c, k) => s.hands[(k + s.hand) % s.n].push(c));
  s.hands = s.hands.map(h => prSort(s, h));
  s.played = [];
  s.top = null;
  s.passers = [];
  s.out = [];
  s.said = s.names.map(() => null);
  s.got = s.names.map(() => []);
  s.ready = s.names.map(() => false);
  s.givers = [];
  if (!s.order) { // the first hand: whoever has the 3 of clubs leads
    s.titles = null;
    s.turn = s.hands.findIndex(h => h.includes('3C'));
    s.phase = 'play';
    return;
  }
  // The swap: the Scum's 2 best go to the President (and the Vice-Scum's best to the Vice-President); they give back.
  const o = s.order, pairs = [[o[0], o[s.n - 1], 2]];
  if (s.n >= 4) pairs.push([o[1], o[s.n - 2], 1]);
  for (const [top, bottom, n] of pairs) {
    const best = s.hands[bottom].slice(-n);
    s.hands[bottom] = without(s.hands[bottom], best);
    s.hands[top] = prSort(s, [...s.hands[top], ...best]);
    s.got[top] = best;
    s.givers.push({ seat: top, to: bottom, n, done: false });
  }
  s.turn = o[s.n - 1]; // the Scum leads
  s.phase = 'swap';
}
function prOut(s, i) {
  s.out.push(i);
  if (s.out.length === 1) fx(s, 'out', 'President!', i, true);
  else fx(s, 'say', `Out ${prNth(s.out.length)}`, i);
}
function prTitles(n) {
  const t = Array(n).fill('Citizen');
  t[0] = 'President';
  t[n - 1] = 'Scum';
  if (n >= 4) { t[1] = 'Vice-President'; t[n - 2] = 'Vice-Scum'; }
  return t;
}
function prEndHand(s) {
  for (const i of prActive(s)) s.out.push(i);
  s.order = [...s.out];
  const t = prTitles(s.n);
  s.titles = s.names.map((_, i) => t[s.order.indexOf(i)]);
  s.order.forEach((i, place) => { s.points[i] += s.n - 1 - place; });
  s.pres[s.order[0]]++;
  fx(s, 'say', 'Scum!', s.order[s.n - 1]);
  const done = s.o.win === 'titles' ? s.pres.some(p => p >= s.toWin) : s.hand >= s.total;
  s.turn = null;
  if (done) {
    const by = s.o.win === 'titles' ? (a, b) => s.pres[b] - s.pres[a] || s.points[b] - s.points[a] : (a, b) => s.points[b] - s.points[a] || s.pres[b] - s.pres[a];
    const places = s.names.map((_, i) => i).sort(by);
    s.phase = 'done';
    s.over = { places, head: ['Points', 'President'], rows: places.map(i => ({ seat: i, cells: [s.points[i], `×${s.pres[i]}`] })), note: `Last hand: ${s.names[s.order[0]]} was President, ${s.names[s.order[s.n - 1]]} Scum.` };
  } else {
    s.phase = 'score';
    s.ready = s.names.map(() => false);
    s.auto = 30000;
  }
}

// ---------- Computer player: play the lowest that beats it, without breaking up sets or wasting top cards early ----------
function prBot(s, i) {
  const h = s.hands[i], groups = [];
  for (const c of h) { const g = groups.find(x => (isJoker(x[0]) ? isJoker(c) : x[0][0] === c[0] && !isJoker(c))); if (g) g.push(c); else groups.push([c]); }
  groups.sort((a, b) => prRankOf(a[0], s.rev) - prRankOf(b[0], s.rev));
  const top = g => prRankOf(g[0], s.rev) >= 12; // a 2 or a joker (or a 3 in a revolution)
  if (!s.top) { // lead the lowest group whole (top cards last)
    const lead = groups.find(g => !top(g) || groups.every(top)) ?? groups[0];
    return { t: 'lay', cs: lead.slice(0, 4) };
  }
  const n = s.top.cs.length, fits = groups.filter(g => g.length >= n && prRankOf(g[0], s.rev) > s.top.rank);
  const pick = fits.find(g => g.length === n && !top(g)) ?? fits.find(g => !top(g)) ?? (h.length <= 5 || groups.every(top) ? fits[0] : null);
  return pick ? { t: 'lay', cs: pick.slice(0, n) } : { t: 'pass' };
}
