// Texas Hold'em, no limit, played as a sit-and-go: 2-10 players start with 1000 chips, blinds go up every few hands,
// and the last player with chips wins. Two cards each plus five shared cards; the best five of seven wins the pot.
// One simplification: any raise, even an all-in short of a full raise, lets the others raise again.
const PK_START = 1000;
const PK_BLINDS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [250, 500], [400, 800], [600, 1200], [1000, 2000]];
const PK_STREETS = ['Pre-flop', 'Flop', 'Turn', 'River'];

GAMES.holdem = {
  id: 'holdem', name: "Texas Hold'em", min: 2, max: 10, bots: true,
  blurb: 'Poker with two cards each and five shared. Last one with chips wins.',
  lengths: { short: 'Blinds go up every 4 hands', standard: 'Blinds go up every 8 hands' },
  rules: [
    'Everyone starts with <b>1000 chips</b>. Lose them all and you\'re out; the last player with chips wins.',
    'You get two cards only you can see. Five shared cards come out in steps: three (the flop), one (the turn), one (the river).',
    'Before each step and after the last, there\'s a round of betting. <b>Check</b> (bet nothing), <b>Call</b> (match the bet), <b>Raise</b>, or <b>Fold</b> (give up the hand).',
    'The two players after the dealer (D) put in the small and big <b>blinds</b> to start the pot. Blinds go up every few hands.',
    'If more than one player is left at the end, the best five-card hand from your two cards and the five shared wins the pot.',
    'Hands, best first: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card.',
  ],
  start(names, opts) {
    const s = { names, n: names.length, chips: names.map(() => PK_START), hand: 0, perLevel: opts.length === 'short' ? 4 : 8, rnd: opts.rnd ?? rand, button: -1, busted: [], auto: null };
    pkNewHand(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'bet') return [s.turn];
    if (s.phase === 'result') return s.names.map((_, i) => i).filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'result' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; pkNewHand(s); }
      return true;
    }
    return pkBetMove(s, i, m);
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'street') pkDealStreet(s);
    else if (s.phase === 'result') { s.ready.fill(true); pkNewHand(s); }
  },
  view(s, me) {
    const pot = s.contrib.reduce((a, b) => a + b, 0), show = s.phase === 'result' && s.showdown, mine = s.hole[me] ?? [];
    const { buttons, status } = pkActions(s, me, pot);
    return {
      layout: 'arc',
      seats: pkSeats(s, me, show),
      hand: mine.map(c => ({ c, ok: false, win: show && s.result.best[me]?.includes(c) })),
      handMode: 'none',
      handNote: mine.length && s.board.length && !s.folded[me] ? bestHand([...mine, ...s.board]).name : '',
      center: [{ kind: 'board', cards: s.board, pot: pot ? `Pot ${pot}` : '', win: show ? s.result.bestAll : [] }],
      info: `Blinds ${s.blinds[0]}/${s.blinds[1]} · Hand ${s.hand}${s.phase === 'bet' ? ` · ${PK_STREETS[s.street]}` : ''}`,
      status, buttons, summary: null,
      out: !s.chips[me] && !s.in[me] && s.phase !== 'result' ? pkPlace(s, me) : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'result') return { t: 'ready' };
    return pkBot(s, i);
  },
};

// One betting move (fold, check, call or raise to an amount) by the player to act. Shared with five-card draw.
function pkBetMove(s, i, m) {
  if (s.phase !== 'bet' || s.turn !== i) return false;
  const toCall = s.max - s.bet[i];
  if (m.t === 'fold') { s.folded[i] = true; s.said[i] = 'Fold'; }
  else if (m.t === 'check') { if (toCall) return false; s.said[i] = 'Check'; }
  else if (m.t === 'call') { if (!toCall) return false; pkPut(s, i, Math.min(toCall, s.chips[i])); s.said[i] = s.chips[i] ? 'Call' : 'All in'; }
  else if (m.t === 'raise') {
    const to = Math.floor(m.to), all = s.bet[i] + s.chips[i];
    if (!(to > s.max && to <= all && (to >= s.max + s.minRaise || to === all))) return false;
    if (to - s.max >= s.minRaise) s.minRaise = to - s.max;
    s.raises++;
    pkPut(s, i, to - s.bet[i]);
    s.said[i] = !s.chips[i] ? 'All in' : s.max ? `Raise ${to}` : `Bet ${to}`;
  if (!s.chips[i]) fx(s, 'say', 'All in!', i);
    s.max = to;
    s.acted.fill(false);
  } else return false;
  s.acted[i] = true;
  pkNext(s, i);
  return true;
}
const pkSeats = (s, me, show) => s.names.map((_, i) => ({
  score: s.chips[i] || s.in[i] ? `${s.chips[i]} chips` : 'Out',
  bet: s.bet[i],
  tag: s.result?.won[i] ? `Wins ${s.result.won[i]}` : s.said[i] ?? '',
  dealer: i === s.button,
  cards: !s.in[i] || s.folded[i] ? 0 : show && i !== me ? s.hole[i] : s.hole[i].length,
  dim: !s.in[i] || s.folded[i],
}));
// The betting buttons and status for this seat (and Next hand after a showdown).
function pkActions(s, me, pot) {
  let buttons = [], status = null;
  if (s.phase === 'bet' && s.turn === me) {
    const toCall = s.max - s.bet[me], all = s.bet[me] + s.chips[me];
    buttons.push({ label: 'Fold', move: { t: 'fold' } });
    buttons.push(toCall ? { label: toCall >= s.chips[me] ? `All in ${all}` : `Call ${toCall}`, move: { t: 'call' }, primary: true } : { label: 'Check', move: { t: 'check' }, primary: true });
    if (all > s.max && toCall < s.chips[me]) // opens the betting panel: presets, a slider, and a confirm
      buttons.push({ label: s.max ? 'Raise' : 'Bet', move: { t: 'raise' }, amount: { min: Math.min(all, s.max + s.minRaise), max: all, step: s.blinds[1], pot: pot + toCall, base: s.max, raise: !!s.max } });
    status = toCall ? `${toCall} to call` : 'Your turn';
  } else if (s.phase === 'result') {
    status = s.result.lines.join(' · ');
    if (!s.ready[me] && (s.in[me] || s.chips[me])) buttons = [{ label: 'Next hand', move: { t: 'ready' }, primary: true }];
  }
  return { buttons, status };
}

const pkLive = s => s.names.map((_, i) => i).filter(i => s.in[i] && !s.folded[i]);
const pkNextSeat = (s, i, ok) => { for (let k = 1; k <= s.n; k++) { const j = (i + k) % s.n; if (ok(j)) return j; } return -1; };
function pkPut(s, i, amt) { s.chips[i] -= amt; s.bet[i] += amt; s.contrib[i] += amt; }
function pkNewHand(s) {
  for (const i of s.names.keys()) if (!s.chips[i] && !s.busted.includes(i)) s.busted.push(i); // (several in one hand: in seat order)
  const alive = s.names.map((_, i) => i).filter(i => s.chips[i] > 0);
  if (alive.length <= 1) return pkOver(s, alive);
  s.hand++;
  s.deals = (s.deals ?? 0) + 1;
  s.blinds = PK_BLINDS[Math.min(PK_BLINDS.length - 1, Math.floor((s.hand - 1) / s.perLevel))];
  s.button = pkNextSeat(s, s.button, j => s.chips[j] > 0);
  const deck = s.real ? [] : shuffle(newDeck(), s.rnd); // (real cards: js/realcards.js)
  s.deck = deck;
  s.in = s.names.map((_, i) => s.chips[i] > 0);
  s.hole = s.names.map((_, i) => (!s.in[i] ? null : s.real ? [] : s.draw ? sortCards(deck.splice(-5)) : [deck.pop(), deck.pop()]));
  s.board = [];
  s.discards = []; // (five-card draw's thrown cards)
  s.folded = s.names.map(() => false);
  s.bet = s.names.map(() => 0);
  s.contrib = s.names.map(() => 0);
  s.said = s.names.map(() => null);
  s.acted = s.names.map(() => false);
  s.result = null;
  s.showdown = false;
  s.street = 0;
  s.raises = 0;
  const heads = alive.length === 2;
  const sb = heads ? s.button : pkNextSeat(s, s.button, j => s.in[j]);
  const bb = pkNextSeat(s, sb, j => s.in[j]);
  pkPut(s, sb, Math.min(s.blinds[0], s.chips[sb]));
  pkPut(s, bb, Math.min(s.blinds[1], s.chips[bb]));
  s.max = s.blinds[1];
  s.minRaise = s.blinds[1];
  s.phase = 'bet';
  s.turn = bb;
  if (s.real) { s.bb = bb; s.ending = false; return rlAsk(s, s.draw ? 'five' : 'hole'); }
  pkNext(s, bb);
}
// After a move by seat i: the next player who still has to act, or the end of the betting round.
function pkNext(s, i) {
  const live = pkLive(s);
  if (live.length === 1) return pkAward(s, live);
  const next = pkNextSeat(s, i, j => s.in[j] && !s.folded[j] && s.chips[j] > 0 && (!s.acted[j] || s.bet[j] < s.max));
  if (next >= 0) { s.turn = next; return; }
  s.turn = null;
  if (s.real) return rlRoundOver(s);
  if (s.draw) return s.street === 0 ? drStartSwap(s) : pkAward(s, live); // (five-card draw: the swap, then the showdown)
  if (s.street === 3) return pkAward(s, live);
  s.phase = 'street';
  s.auto = 800;
}
function pkDealStreet(s) {
  s.bet.fill(0);
  s.max = 0;
  s.minRaise = s.blinds[1];
  s.raises = 0;
  s.acted.fill(false);
  s.said = s.said.map((x, i) => (s.folded[i] || (s.in[i] && !s.chips[i]) ? x : null));
  s.street++;
  if (!s.real) s.board.push(...s.deck.splice(-(s.street === 1 ? 3 : 1)));
  const canAct = pkLive(s).filter(i => s.chips[i] > 0);
  if (canAct.length <= 1) { // everyone else is all in: deal the rest out
    if (s.street === 3) return pkAward(s, pkLive(s));
    s.phase = 'street';
    s.auto = 1000;
    return;
  }
  s.phase = 'bet';
  s.turn = pkNextSeat(s, s.button, j => canAct.includes(j));
}
// The main pot and side pots: [{ amount, who: the live players who can win it }].
function pkPots(s, live) {
  const pots = [];
  let prev = 0, carry = 0;
  for (const L of [...new Set(s.contrib.filter(x => x > 0))].sort((a, b) => a - b)) {
    const members = s.names.map((_, i) => i).filter(i => s.contrib[i] >= L), who = members.filter(i => live.includes(i)), amount = (L - prev) * members.length + carry;
    prev = L;
    carry = who.length ? 0 : amount;
    if (!who.length) continue;
    if (pots.at(-1)?.who.length === who.length) pots.at(-1).amount += amount; else pots.push({ amount, who }); // (the same players: one pot)
  }
  if (carry && pots.length) pots.at(-1).amount += carry; // (someone bet more than any live player has, then folded)
  return pots;
}
// Shares a pot between its winners; odd chips go to the first ones after the dealer.
function pkSplit(s, won, amount, winners) {
  const from = i => (i - s.button - 1 + s.n) % s.n;
  [...winners].sort((a, b) => from(a) - from(b)).forEach((w, k) => { won[w] += Math.floor(amount / winners.length) + (k < amount % winners.length ? 1 : 0); });
}
// Pays out every pot (main pot and side pots) to the best hands among the players who put chips in it.
function pkAward(s, live) {
  s.phase = 'result';
  s.turn = null;
  const won = s.names.map(() => 0), best = {};
  s.showdown = live.length > 1;
  const lines = [];
  if (!s.showdown) {
    won[live[0]] = s.contrib.reduce((a, b) => a + b, 0);
    lines.push(`${s.names[live[0]]} wins ${won[live[0]]}`);
  } else {
    for (const i of live) best[i] = bestHand([...s.hole[i], ...s.board]);
    for (const { amount, who } of pkPots(s, live)) {
      const top = Math.max(...who.map(i => best[i].score));
      pkSplit(s, won, amount, who.filter(i => best[i].score === top));
    }
    for (const i of live) if (won[i]) lines.push(`${s.names[i]} wins ${won[i]} with ${best[i].name.toLowerCase()}`);
    for (const i of live) if (won[i]) fx(s, 'win', `${best[i].name}!`, i, won[i] >= s.blinds[1] * 10);
  }
  won.forEach((w, i) => { s.chips[i] += w; });
  const winner = won.indexOf(Math.max(...won));
  s.result = { won, lines, best: Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.cards])), bestAll: s.showdown ? best[winner].cards : [] };
  s.bet.fill(0);
  s.ready = s.names.map((_, i) => !s.in[i]); // (players already out don't hold up the next hand)
  s.auto = s.showdown ? 7000 : 3500;
}
// Final places: the winner, then everyone in reverse order of going out.
const pkPlaces = s => [...s.names.keys()].filter(i => !s.busted.includes(i)).concat([...s.busted].reverse());
const pkPlace = (s, i) => pkPlaces(s).indexOf(i) + 1;
function pkOver(s, alive) {
  s.phase = 'done';
  const places = pkPlaces(s);
  s.over = { places, head: ['Chips'], rows: places.map(i => ({ seat: i, cells: [s.chips[i]] })), note: `${s.names[places[0]]} took every chip in ${s.hand} hands.` };
}

// ---------- Computer player: simulates the rest of the deal to estimate its chance of winning ----------
let PK_ITERS = 150; // deals simulated per decision (tools/check.js lowers it)
function pkEquity(hole, board, opps, iters = PK_ITERS) {
  const deck = without(newDeck(), [...hole, ...board]), need = 5 - board.length;
  let win = 0;
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < need + opps * 2; k++) { const j = k + Math.floor(Math.random() * (deck.length - k)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
    const b = board.concat(deck.slice(0, need)), mine = bestHand([...hole, ...b]).score;
    let ties = 1, lost = false;
    for (let o = 0; o < opps && !lost; o++) {
      const sc = bestHand([deck[need + o * 2], deck[need + o * 2 + 1], ...b]).score;
      if (sc > mine) lost = true; else if (sc === mine) ties++;
    }
    if (!lost) win += 1 / ties;
  }
  return win / iters;
}
function pkBot(s, i) {
  const toCall = s.max - s.bet[i], all = s.bet[i] + s.chips[i];
  const pot = s.contrib.reduce((a, b) => a + b, 0), opps = pkLive(s).length - 1;
  const eq = s.draw ? drEquity(s.hole[i], opps) : pkEquity(s.hole[i], s.board, opps);
  const fair = 1 / (opps + 1), odds = toCall / (pot + toCall), r = Math.random();
  const bold = 0.85 + ((i * 37) % 10) / 25; // each seat plays a little differently
  const raise = to => ({ t: 'raise', to: Math.min(all, Math.max(to, s.max + s.minRaise)) });
  const canRaise = all > s.max && toCall < s.chips[i] && s.raises < 3;
  if (canRaise && (eq * bold > Math.min(0.8, fair * 2.2) || (eq * bold > fair * 1.5 && r < 0.25))) {
    if (eq > 0.8 && r < 0.4) return raise(all);
    return raise(eq > 0.6 ? s.max + Math.round((pot + toCall) * 0.75) : s.max + s.minRaise);
  }
  if (!toCall) return canRaise && s.street > 0 && r < 0.07 ? raise(s.max + s.minRaise) : { t: 'check' }; // the odd bluff
  if (eq * bold >= odds * 1.1 || (toCall <= s.blinds[1] && eq > fair * 0.75)) return { t: 'call' };
  return { t: 'fold' };
}
