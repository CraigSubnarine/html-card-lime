// Poker with a real pack of cards: the cards are on the table in front of you, and the phones are the chips. They post
// the blinds, take turns, do the betting, keep the side pots, and pay out. Nobody's cards are ever in here, so whoever
// has the dealer button says when cards are dealt and who won. The betting is Hold'em's (js/holdem.js).
//
// Phases: deal (the dealer deals, then taps) -> bet -> ... -> who (the dealer marks who won each pot) -> result.
// G.real tells the table (js/table.js) not to play for someone whose phone went to sleep; the host can, on their say.
const RL_STEPS = { // what the dealer does, the button once it's done, and what the middle of the table says
  hole: ['deal 2 cards each, face down', 'Cards are dealt', 'Deal the cards'],
  five: ['deal 5 cards each, face down', 'Cards are dealt', 'Deal the cards'],
  flop: ['burn a card, then deal 3 face up', 'The flop is out', 'The flop: 3 cards'],
  turn: ['burn a card, then deal 1 face up', 'The turn is out', 'The turn: 1 card'],
  river: ['burn a card, then deal the last one face up', 'The river is out', 'The river: 1 card'],
  rest: ['no more betting, so deal until there are 5 shared cards', 'All 5 are out', 'Deal the rest'],
  swap: ['go round swapping up to 3 cards each', 'Swaps are done', 'Swap up to 3 cards'],
};
const RL_RULES = [
  'Play with <b>your own pack of cards</b>. Everyone uses their phone for chips and betting, so you don\'t need real chips.',
  'The host lists the players <b>in the order you\'re sitting</b>, going clockwise, so turns go round the table.',
  'The player with the <b>D</b> deals. Their phone says what to deal, and they tap when it\'s done. The blinds go in by themselves.',
  'On your turn: <b>Check</b>, <b>Call</b>, <b>Raise</b> or <b>Fold</b>. The phones keep the pot and any side pots.',
  'At the end, show your cards. The dealer taps who won (more than one for a split) and pays out. Wrong tap? <b>Fix the winner</b>.',
  'Run out of chips and you can buy back in, unless the host turned that off. The dealer can end the game after any hand, and everyone sees who\'s up and who\'s down.',
];

function realPoker(baseId, draw) {
  const base = GAMES[baseId], id = `${baseId}-real`;
  GAMES[id] = {
    id, base: baseId, real: true, name: base.name, min: 2, max: base.max, bots: false,
    blurb: 'Your own pack of cards on the table. The phones do the chips and the betting.',
    lengths: base.lengths, lengthLabels: ['Faster', 'Slower'], rules: [...RL_RULES, base.rules.at(-1)],
    options: [
      { id: 'chips', label: 'Starting chips', on: '1000', choices: [['500', '500'], ['1000', '1,000'], ['2000', '2,000'], ['5000', '5,000']] },
      { id: 'fixed', label: 'Blinds stay at 10/20', on: false },
      { id: 'rebuy', label: 'Out of chips? You can buy back in', on: true },
    ],
    start(names, opts) {
      const buy = [500, 1000, 2000, 5000].includes(+opts.chips) ? +opts.chips : PK_START;
      const s = { real: true, draw, names, n: names.length, buy, rebuy: opts.rebuy !== false, chips: names.map(() => buy), paidIn: names.map(() => buy), left: names.map(() => 0), gone: [],
        hand: 0, perLevel: opts.fixed ? Infinity : opts.length === 'short' ? 4 : 8, rnd: opts.rnd ?? rand, button: -1, busted: [], auto: null };
      pkNewHand(s);
      return s;
    },
    waiting: s => (s.phase === 'bet' ? [s.turn] : s.phase === 'done' ? [] : [rlDealer(s)]),
    canAct: (s, i) => GAMES[id].waiting(s).includes(i) || rlCanBuy(s, i),
    apply(s, i, m) {
      const ok = rlMove(s, i, m);
      s.auto = null; // (people deal and talk at their own speed: nothing moves on by itself)
      return ok;
    },
    advance() {},
    view: rlView,
    // Only for someone who has left for good: the rest of this hand without them. (And for tools/check.js.)
    bot(s, i) {
      if (s.phase === 'bet') return { t: s.max > s.bet[i] ? 'fold' : 'check' };
      if (s.phase === 'deal') return { t: 'dealt' };
      if (s.phase === 'who') return s.picks.length ? { t: 'pay' } : { t: 'pick', i: s.pots[s.pot].who[0] };
      return { t: 'next' };
    },
  };
}
realPoker('holdem', false);
realPoker('draw', true);

// Whoever has the button deals and settles up; if they've left for good, the host does.
const rlDealer = s => (s.gone[s.button] ? 0 : s.button);
const rlCanBuy = (s, i) => s.rebuy && !s.chips[i] && !s.left[i] && !s.gone[i] && (s.phase === 'result' || (s.phase !== 'done' && !s.in[i]));
function rlAsk(s, step) { s.phase = 'deal'; s.step = step; }
// A betting round is over with two or more still in (js/holdem.js calls this).
function rlRoundOver(s) {
  const last = pkLive(s).filter(i => s.chips[i] > 0).length <= 1; // everyone else is all in: no more betting
  s.turn = null;
  if (s.draw) return s.street === 0 ? rlAsk(s, 'swap') : rlShow(s);
  if (s.street === 3) return rlShow(s);
  rlAsk(s, last ? 'rest' : ['flop', 'turn', 'river'][s.street]);
}
function rlMove(s, i, m) {
  if (m.t === 'buy') {
    if (!rlCanBuy(s, i)) return false;
    s.chips[i] = s.buy;
    s.paidIn[i] += s.buy;
    s.busted = s.busted.filter(k => k !== i);
    fx(s, 'say', 'Buys back in', i);
    return true;
  }
  if (s.phase === 'bet') return pkBetMove(s, i, m);
  if (i !== rlDealer(s)) return false;
  if (s.phase === 'deal' && m.t === 'dealt') {
    if (s.step === 'hole' || s.step === 'five') { s.phase = 'bet'; pkNext(s, s.bb); }
    else if (s.step === 'swap') drStartBetting(s);
    else if (s.step === 'rest') rlShow(s);
    else pkDealStreet(s);
    return true;
  }
  if (s.phase === 'who') {
    const pot = s.pots[s.pot];
    if (m.t === 'pick' && pot.who.includes(m.i)) { s.picks = s.picks.includes(m.i) ? s.picks.filter(k => k !== m.i) : [...s.picks, m.i]; return true; }
    if (m.t === 'pay' && s.picks.length) { pot.win = s.picks; rlNextPot(s); return true; }
    return false;
  }
  if (s.phase !== 'result') return false;
  if (m.t === 'next' && !s.ending) return rlNext(s), true;
  if (m.t === 'fix' && s.showdown) { s.result.won.forEach((w, k) => { s.chips[k] -= w; }); s.result = null; rlShow(s); return true; }
  if (m.t === 'end') { s.ending = true; return true; }
  if (m.t === 'stay' && s.ending) { s.ending = false; return true; }
  if (m.t === 'endNow' && s.ending) return rlEnd(s), true;
  return false;
}
// Cards on the table: one pot at a time, who won it? A pot only one player can win needs no asking.
function rlShow(s) {
  s.showdown = true;
  s.phase = 'who';
  s.turn = null;
  s.said = s.said.map((x, k) => (s.folded[k] ? x : null));
  s.pots = pkPots(s, pkLive(s)).map(p => ({ ...p, win: p.who.length === 1 ? p.who : null }));
  s.asked = s.pots.filter(p => !p.win).length;
  rlNextPot(s);
}
function rlNextPot(s) {
  s.picks = [];
  s.pot = s.pots.findIndex(p => !p.win);
  if (s.pot >= 0) return;
  const won = s.names.map(() => 0);
  for (const p of s.pots) pkSplit(s, won, p.amount, p.win);
  won.forEach((w, k) => { s.chips[k] += w; });
  s.result = { won, lines: won.flatMap((w, k) => (w ? [`${s.names[k]} gets ${w}`] : [])) };
  won.forEach((w, k) => { if (w) fx(s, 'win', `+${w}`, k, w >= s.blinds[1] * 10); });
  s.bet.fill(0);
  s.phase = 'result';
}
// The next hand. Someone who left takes their chips off the table, and gets them back if they return.
function rlNext(s) {
  for (let k = 0; k < s.n; k++) {
    if (s.gone[k] && s.chips[k]) { s.left[k] = s.chips[k]; s.chips[k] = 0; } else if (!s.gone[k] && s.left[k]) { s.chips[k] = s.left[k]; s.left[k] = 0; s.busted = s.busted.filter(j => j !== k); }
  }
  if (s.chips.filter(c => c > 0).length <= 1) return rlEnd(s);
  pkNewHand(s);
}
function rlEnd(s) {
  for (let k = 0; k < s.n; k++) if (!s.chips[k] && !s.busted.includes(k)) s.busted.push(k);
  const has = k => s.chips[k] + s.left[k], net = k => has(k) - s.paidIn[k], sign = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
  const places = pkPlaces(s).sort((a, b) => net(b) - net(a)); // (level: whoever went out later is ahead)
  s.phase = 'done';
  s.over = { places, head: ['Paid in', 'Chips', 'Up / down'], rows: places.map(k => ({ seat: k, cells: [s.paidIn[k], has(k), sign(net(k))] })), note: `${s.hand} hand${s.hand > 1 ? 's' : ''} played.` };
}

function rlView(s, me) {
  const pot = s.phase === 'result' || s.phase === 'done' ? 0 : s.contrib.reduce((a, b) => a + b, 0), boss = rlDealer(s), mine = me === boss, name = s.names[boss];
  let buttons = [], status = '', note = '';
  if (s.phase === 'bet') { ({ buttons, status } = pkActions(s, me, pot)); status ??= `${s.names[s.turn]} to bet`; }
  else if (s.phase === 'deal') {
    const [what, done, title] = RL_STEPS[s.step];
    note = title;
    status = mine ? what[0].toUpperCase() + what.slice(1) : `${name}: ${what}`;
    if (mine) buttons = [{ label: done, move: { t: 'dealt' }, primary: true }];
  } else if (s.phase === 'who') {
    const p = s.pots[s.pot], which = s.asked < 2 ? 'the pot' : s.pots.findIndex(x => x.who.length > 1) === s.pot ? 'the main pot' : 'the side pot';
    note = 'Show your cards';
    status = mine ? `Who won ${which} of ${p.amount}? Tap more than one for a split.` : `${name} marks who won ${which} of ${p.amount}`;
    if (mine) {
      buttons = p.who.map(i => ({ label: `${s.picks.includes(i) ? '✓ ' : ''}${s.names[i]}`, move: { t: 'pick', i } }));
      if (s.picks.length) buttons.push({ label: s.picks.length > 1 ? `Split ${p.amount}` : `Pay out ${p.amount}`, move: { t: 'pay' }, primary: true });
    }
  } else if (s.phase === 'result') {
    status = s.result.lines.join(' · ');
    if (mine && s.ending) { status = 'End the game for everyone?'; buttons = [{ label: 'End it', move: { t: 'endNow' } }, { label: 'Keep playing', move: { t: 'stay' }, primary: true }]; }
    else if (mine) {
      buttons = [{ label: 'Next hand', move: { t: 'next' }, primary: true }, { label: 'End game', move: { t: 'end' } }];
      if (s.showdown) buttons.splice(1, 0, { label: 'Fix the winner', move: { t: 'fix' } });
    }
  }
  if (rlCanBuy(s, me)) buttons.push({ label: `Buy in again for ${s.buy}`, move: { t: 'buy' }, primary: !mine });
  const street = s.phase === 'bet' ? ` · ${(s.draw ? DR_STREETS : PK_STREETS)[s.street]}` : '';
  return {
    layout: 'arc', seats: pkSeats(s, me, false), hand: [], handMode: 'none', handNote: '',
    center: [{ kind: 'board', cards: [], slots: 0, pot: pot ? `Pot ${pot}` : '', note }],
    info: `Blinds ${s.blinds[0]}/${s.blinds[1]} · Hand ${s.hand}${street}`,
    status, buttons, summary: null,
    out: !s.rebuy && !mine && !s.chips[me] && !s.in[me] && s.phase !== 'result' ? pkPlace(s, me) : null,
  };
}
