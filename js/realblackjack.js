// Blackjack with a real pack of cards: one person deals from the pack, and the phones hold everyone's chips and bets.
// No cards in here: players say hit or stand out loud, tap Double or Split when they put more chips down, and the
// dealer marks each hand. Whoever deals covers the bets, so what they win or lose as dealer is counted too.
//
// Phases: bet -> deal -> play -> settle (the dealer marks each hand in turn) -> result.
const RB_PAY = { won: b => b * 2, tie: b => b, lost: () => 0, bj: b => b + Math.floor(b * 1.5) }; // what comes back to the player
const RB_SAYS = { won: 'Won', tie: 'Tie', lost: 'Lost', bj: 'Blackjack!' };

GAMES['blackjack-real'] = {
  id: 'blackjack-real', base: 'blackjack', real: true, name: 'Blackjack', min: 2, max: 10, bots: false,
  blurb: 'Your own pack of cards, and one of you deals. The phones do the bets and payouts.',
  lengths: { short: 'Play as long as you like', standard: 'Play as long as you like' },
  rules: [
    'Play with <b>your own pack of cards</b> (two or more packs are better for a big table). One person is the <b>dealer</b>; everyone else bets on their phone.',
    'Everyone bets. Then the dealer gives each player two cards face up, and takes two: one up, one down.',
    'Get closer to <b>21</b> than the dealer without going over. Picture cards count 10, aces 1 or 11. Say <b>hit</b> or <b>stand</b> out loud.',
    '<b>Double</b> your bet for exactly one more card, or <b>split</b> a pair into two hands: tap it on your phone, and your extra chips go in.',
    'The dealer draws until 17 or more, then taps how each hand did. <b>Blackjack</b> (an ace and a ten-card) pays 3 to 2, and a tie gets your bet back. Wrong tap? <b>Fix the payouts</b>.',
    'The dealer covers the bets, so the dealer goes up when players lose and down when they win. At the end everyone sees who\'s up and who\'s down.',
  ],
  options: [
    { id: 'dealer', label: 'Who deals', on: 'host', choices: [['host', 'The host, every hand'], ['turns', 'Take turns, one hand each']] },
    { id: 'chips', label: 'Starting chips', on: '1000', choices: [['500', '500'], ['1000', '1,000'], ['2000', '2,000'], ['5000', '5,000']] },
    { id: 'rebuy', label: 'Out of chips? You can buy back in', on: true },
  ],
  start(names, opts) {
    const buy = [500, 1000, 2000, 5000].includes(+opts.chips) ? +opts.chips : BJ_START, turns = opts.dealer === 'turns', has = names.map((_, i) => (i || turns ? buy : 0)); // (a host who always deals needs no chips)
    const s = { real: true, names, n: names.length, turns, buy, rebuy: opts.rebuy !== false, chips: [...has], paidIn: [...has], bank: names.map(() => 0), last: names.map(() => 25), gone: [], round: 0, dealer: turns ? -1 : 0, auto: null };
    rbRound(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'done') return [];
    const late = s.phase === 'bet' ? rbToBet(s) : [];
    return late.length ? late : [rbBoss(s)];
  },
  canAct: (s, i) => s.phase !== 'done' && (i === rbBoss(s) || rbToBet(s).includes(i) || rbCanBuy(s, i) || (s.phase === 'play' && !!s.hands[i])),
  apply(s, i, m) {
    const ok = rbMove(s, i, m);
    if (ok && s.phase === 'bet' && !rbToBet(s).length && s.hands.some(Boolean)) s.phase = 'deal';
    return ok;
  },
  advance() {},
  view: rbView,
  // Only for someone who has left for good. (And for tools/check.js.)
  bot(s, i) {
    if (s.phase === 'bet') return rbToBet(s).includes(i) ? { t: 'skip' } : { t: 'end' };
    return { deal: { t: 'dealt' }, play: { t: 'settle' }, settle: { t: 'mark', r: 'won' }, result: { t: 'next' } }[s.phase];
  },
};
const rbBoss = s => (s.gone[s.dealer] ? 0 : s.dealer); // (the host settles up if the dealer has left for good)
const rbCanBet = (s, i) => i !== s.dealer && s.chips[i] >= BJ_MIN;
const rbToBet = s => (s.phase === 'bet' ? [...s.names.keys()].filter(i => rbCanBet(s, i) && !s.hands[i] && !s.skip[i]) : []);
const rbCanBuy = (s, i) => s.rebuy && (s.turns || i !== 0) && s.chips[i] < BJ_MIN && !s.gone[i] && s.phase !== 'done' && !s.hands[i]?.some(h => !h.r);
function rbRound(s) {
  s.round++;
  s.deals = s.round;
  if (s.turns) { let k = 0; do { s.dealer = (s.dealer + 1) % s.n; } while ((s.gone[s.dealer] || !s.names.some((_, i) => !s.gone[i] && rbCanBet(s, i))) && ++k < s.n); } // (someone has to be able to bet)
  s.hands = s.names.map(() => null); // each player's hands this round: [{ bet, r: how it ended }], two after a split
  s.skip = s.names.map(() => false);
  s.queue = [];
  s.ending = false;
  s.phase = 'bet';
}
const rbPut = (s, i, n) => { s.chips[i] -= n; };
function rbMove(s, i, m) {
  const boss = i === rbBoss(s), mine = s.hands[i];
  if (m.t === 'buy') {
    if (!rbCanBuy(s, i)) return false;
    s.chips[i] += s.buy;
    s.paidIn[i] += s.buy;
    fx(s, 'say', 'Buys back in', i);
    return true;
  }
  if (s.phase === 'bet' && rbToBet(s).includes(i)) {
    if (m.t === 'skip') return s.skip[i] = true;
    const n = Math.floor(m.n);
    if (m.t === 'bet' && n >= BJ_MIN && n <= s.chips[i]) { rbPut(s, i, n); s.last[i] = n; s.hands[i] = [{ bet: n, first: n, r: null }]; return true; }
  }
  if (s.phase === 'play' && mine) {
    const h = mine[m.k ?? 0];
    if (m.t === 'double' && h && h.bet === h.first && s.chips[i] >= h.bet) { rbPut(s, i, h.bet); h.bet *= 2; fx(s, 'say', 'Double!', i); return true; }
    if (m.t === 'split' && mine.length === 1 && h.bet === h.first && s.chips[i] >= h.bet) { rbPut(s, i, h.bet); mine.push({ bet: h.bet, first: h.bet, r: null }); fx(s, 'say', 'Split!', i); return true; }
    if (m.t === 'undo' && rbRaised(mine)) { const back = mine.reduce((a, x) => a + x.bet, 0) - mine[0].first; s.chips[i] += back; s.hands[i] = [{ bet: mine[0].first, first: mine[0].first, r: null }]; return true; }
  }
  if (!boss) return false;
  if (s.phase === 'bet' && m.t === 'close' && s.hands.some(Boolean)) { for (const k of rbToBet(s)) s.skip[k] = true; return true; }
  if (s.phase === 'deal' && m.t === 'dealt') { s.phase = 'play'; return true; }
  if (s.phase === 'play' && m.t === 'settle') { rbSettle(s); return true; }
  if (s.phase === 'settle') {
    const q = s.queue, at = q.filter(x => x.h.r).length, now = q[at];
    if (m.t === 'mark' && RB_PAY[m.r] && (m.r !== 'bj' || rbNatural(s, now))) now.h.r = m.r;
    else if (m.t === 'rest' && ['won', 'lost'].includes(m.r)) for (const x of q.slice(at)) x.h.r = m.r;
    else if (m.t === 'back' && at) q[at - 1].h.r = null;
    else if (m.t === 'back') { s.phase = 'play'; return true; }
    else return false;
    if (q.every(x => x.h.r)) { rbPay(s, 1); s.phase = 'result'; for (const x of q) if (x.h.r === 'bj') fx(s, 'win', 'Blackjack!', x.i, true); }
    return true;
  }
  if (s.phase === 'result' && m.t === 'fix') { rbPay(s, -1); rbSettle(s); return true; }
  if (s.phase === 'result' && m.t === 'next' && !s.ending) {
    if (!s.rebuy && !s.names.some((_, k) => !s.gone[k] && s.chips[k] >= BJ_MIN && (s.turns || k))) return rbEnd(s), true; // the dealer has cleaned everyone out
    return rbRound(s), true;
  }
  if (s.phase === 'result' || (s.phase === 'bet' && !s.hands.some(Boolean))) {
    if (m.t === 'end') return s.ending = true;
    if (m.t === 'stay' && s.ending) { s.ending = false; return true; }
    if (m.t === 'endNow' && s.ending) return rbEnd(s), true;
  }
  return false;
}
const rbRaised = hands => hands.length > 1 || hands[0].bet !== hands[0].first;
const rbNatural = (s, x) => !!x && !rbRaised(s.hands[x.i]);
// The dealer goes round the table from their left, one hand at a time.
function rbSettle(s) {
  s.queue = [];
  for (let d = 1; d <= s.n; d++) { const i = (s.dealer + d) % s.n; for (const [k, h] of (s.hands[i] ?? []).entries()) { h.r = null; s.queue.push({ i, k, h }); } }
  s.phase = 'settle';
}
function rbPay(s, way) { // way -1 takes it all back, to fix a wrong tap
  for (const { i, h } of s.queue) { const back = RB_PAY[h.r](h.bet); s.chips[i] += way * back; s.bank[s.dealer] += way * (h.bet - back); }
}
const rbSign = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
function rbEnd(s) {
  const net = k => s.chips[k] + s.bank[k] - s.paidIn[k], places = [...s.names.keys()].sort((a, b) => net(b) - net(a));
  s.phase = 'done';
  s.over = { places, head: ['Paid in', 'Chips', 'As dealer', 'Up / down'], rows: places.map(k => ({ seat: k, cells: [s.paidIn[k], s.chips[k], rbSign(s.bank[k]), rbSign(net(k))] })), note: `${s.round} hand${s.round > 1 ? 's' : ''} played.` };
}

function rbView(s, me) {
  const boss = rbBoss(s), dealing = me === boss, name = s.names[boss], mine = s.hands[me], late = rbToBet(s), at = s.queue.findIndex(x => !x.h.r), now = s.phase === 'settle' ? s.queue[at] : null;
  const anyBets = s.hands.some(Boolean), playing = s.turns || me !== 0;
  let buttons = [], status = '', betting = null;
  if (s.phase === 'bet') {
    if (late.includes(me)) { betting = { chips: s.chips[me], last: Math.min(s.last[me], s.chips[me]), min: BJ_MIN, verb: 'Bet' }; status = 'Tap chips to bet'; }
    else status = late.length ? `Waiting for ${late.length > 2 ? `${late.length} players` : late.map(k => s.names[k]).join(' and ')} to bet` : 'Nobody has chips to bet. Buy in again to keep playing';
    if (dealing && late.length && anyBets) buttons.push({ label: 'Deal without them', move: { t: 'close' } });
    if (betting) buttons.push({ label: `Bet ${betting.last}`, move: { t: 'bet', n: betting.last } }, { label: 'Sit this one out', move: { t: 'skip' } }); // (for the host, if their phone is asleep: they see the chips)
  } else if (s.phase === 'deal') {
    status = dealing ? 'Deal 2 cards each, face up. Yours: one up, one down' : `${name} is dealing`;
    if (dealing) buttons = [{ label: 'Cards are dealt', move: { t: 'dealt' }, primary: true }];
  } else if (s.phase === 'play') {
    status = dealing ? 'Go round: hit or stand? Then play your own hand' : mine ? 'Say hit or stand. Tap here to double or split' : `${name} is going round the table`;
    if (mine) {
      const two = mine.length > 1;
      mine.forEach((h, k) => { if (h.bet === h.first && s.chips[me] >= h.bet) buttons.push({ label: two ? `Double hand ${k + 1}` : 'Double', move: { t: 'double', k } }); });
      if (!rbRaised(mine) && s.chips[me] >= mine[0].bet) buttons.push({ label: 'Split', move: { t: 'split' } });
      if (rbRaised(mine)) buttons.push({ label: 'Undo', move: { t: 'undo' } });
    }
    if (dealing) buttons.push({ label: 'All done: pay out', move: { t: 'settle' }, primary: true });
  } else if (s.phase === 'settle') {
    const who = s.names[now.i] + (s.hands[now.i].length > 1 ? ` (hand ${now.k + 1})` : ''), left = s.queue.length - at;
    status = dealing ? `How did ${who} do? Bet ${now.h.bet}` : `${name} is paying out`;
    if (dealing) {
      buttons = ['won', 'lost', 'tie', ...(rbNatural(s, now) ? ['bj'] : [])].map(r => ({ label: RB_SAYS[r].replace('!', ''), move: { t: 'mark', r } }));
      if (left > 1) buttons.push({ label: 'The rest won', move: { t: 'rest', r: 'won' } }, { label: 'The rest lost', move: { t: 'rest', r: 'lost' } });
      buttons.push({ label: 'Back', move: { t: 'back' } });
    }
  } else if (s.phase === 'result') {
    const net = mine?.reduce((a, h) => a + RB_PAY[h.r](h.bet) - h.bet, 0);
    status = mine ? (net > 0 ? `You won ${net}` : net < 0 ? `You lost ${-net}` : 'You got your bet back') : me === s.dealer ? `Dealer: ${rbSign(s.queue.reduce((a, { h }) => a + h.bet - RB_PAY[h.r](h.bet), 0))} this hand` : '';
    if (dealing) buttons = [{ label: 'Next hand', move: { t: 'next' }, primary: true }, { label: 'Fix the payouts', move: { t: 'fix' } }];
  }
  if (dealing && (s.phase === 'result' || (s.phase === 'bet' && !anyBets))) {
    if (s.ending) { status = 'End the game for everyone?'; buttons = [{ label: 'End it', move: { t: 'endNow' } }, { label: 'Keep playing', move: { t: 'stay' }, primary: true }]; }
    else buttons.push({ label: 'End game', move: { t: 'end' } });
  }
  if (rbCanBuy(s, me)) buttons.push({ label: `Buy in again for ${s.buy}`, move: { t: 'buy' }, primary: !dealing });
  const rows = [{ label: 'Dealer', cards: [], note: me === s.dealer ? 'You deal' : `${s.names[s.dealer]} deals` }];
  for (let i = 0; i < s.n; i++) {
    if (i === s.dealer) continue;
    const hs = s.hands[i], bare = { label: s.names[i], seat: i, cards: [], mine: i === me };
    if (!hs) rows.push({ ...bare, bet: 0, note: s.phase === 'bet' && late.includes(i) ? 'Betting...' : s.chips[i] < BJ_MIN ? 'Out of chips' : 'Sitting out' });
    else hs.forEach((h, k) => rows.push({ ...bare, label: s.names[i] + (hs.length > 1 ? ` (${k + 1})` : ''), bet: h.bet, hl: now?.h === h, note: h.r ? RB_SAYS[h.r] : `Bet ${h.bet}`, net: s.phase === 'result' ? RB_PAY[h.r](h.bet) - h.bet : undefined }));
  }
  return {
    layout: 'bj', seats: s.names.map((_, i) => ({ score: [i || s.turns ? `${s.chips[i]} chips` : '', i === s.dealer || s.bank[i] ? `As dealer ${rbSign(s.bank[i])}` : ''].filter(Boolean).join(' · '), tag: '' })),
    hand: [], handMode: 'none', center: [{ kind: 'rows', rows }], info: `Hand ${s.round}`, status, buttons, summary: null, betting, chips: s.chips[me],
    out: !s.rebuy && playing && !dealing && !s.turns && s.chips[me] < BJ_MIN && !mine ? [...s.chips.keys()].filter(k => k && s.chips[k] >= BJ_MIN).length + 1 : null,
  };
}
