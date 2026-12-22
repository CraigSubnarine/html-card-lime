// Blackjack: 1-10 players each against the dealer, from a 6-pack shoe. Everyone starts with 1000 chips; after a set
// number of hands, the most chips wins (and your final chips are your score). Dealer stands on all 17s and peeks for
// blackjack under an ace or a ten. Blackjack pays 3 to 2; one split per hand (split aces get one card each).
const BJ_START = 1000, BJ_MIN = 10, BJ_BETS = [10, 25, 50, 100, 250];
function bjTotal(cs) {
  let t = 0, aces = 0;
  for (const c of cs) {
    if (c[0] === 'A') { aces++; t += 11; } else t += 'TJQK'.includes(c[0]) ? 10 : +c[0];
  }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { t, soft: aces > 0 };
}
const bjNatural = h => h.cards.length === 2 && !h.split && bjTotal(h.cards).t === 21;

GAMES.blackjack = {
  id: 'blackjack', name: 'Blackjack', min: 1, max: 10, bots: false,
  blurb: 'Beat the dealer to 21. Most chips after the last hand wins.',
  lengths: { short: '10 hands', standard: '20 hands' },
  rules: [
    'Everyone plays against the dealer, starting with <b>1000 chips</b>. After the last hand, the most chips wins, and your chips are your score.',
    'Place a bet, then get two cards. Get closer to <b>21</b> than the dealer without going over. Picture cards count 10, aces 1 or 11.',
    '<b>Hit</b> takes a card, <b>Stand</b> stops. <b>Double</b> doubles your bet for exactly one more card. <b>Split</b> a pair into two hands (once).',
    'An ace and a ten-card dealt together is <b>Blackjack</b>, paid 3 to 2. A tie gets your bet back.',
    'The dealer draws until 17 or more. Run out of chips and you\'re out.',
  ],
  start(names, opts) {
    const rnd = opts.rnd ?? rand;
    const s = { names, n: names.length, chips: names.map(() => BJ_START), lastBet: names.map(() => 25), rounds: opts.length === 'short' ? 10 : 20, round: 0, rnd, shoe: shuffle(newDeck(6), rnd), auto: null };
    bjNewRound(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'bet') return s.seats.filter(i => s.bets[i] == null);
    if (s.phase === 'play') return [s.turn];
    if (s.phase === 'result') return s.seats.filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    if (s.phase === 'bet' && m.t === 'bet') {
      const n = Math.floor(m.n);
      if (s.bets[i] != null || !(n >= BJ_MIN && n <= s.chips[i])) return false;
      s.bets[i] = n;
      s.lastBet[i] = n;
      s.chips[i] -= n;
      if (s.seats.every(k => s.bets[k] != null)) bjDeal(s);
      return true;
    }
    if (s.phase === 'play' && s.turn === i) {
      const hands = s.hands[i], h = hands[s.cur], can = bjCan(s, i);
      if (!can.includes(m.t)) return false;
      if (m.t === 'hit') { h.cards.push(bjDraw(s)); if (bjTotal(h.cards).t >= 21) h.done = true; if (bjTotal(h.cards).t > 21) fx(s, 'say', 'Bust!', i); }
      else if (m.t === 'stand') h.done = true;
      else if (m.t === 'double') { s.chips[i] -= h.bet; h.bet *= 2; h.cards.push(bjDraw(s)); h.done = true; }
      else if (m.t === 'split') {
        s.chips[i] -= h.bet;
        const aces = h.cards[0][0] === 'A';
        hands.splice(0, 1, ...h.cards.map(c => ({ cards: [c, bjDraw(s)], bet: h.bet, split: true, done: aces })));
      }
      bjNext(s);
      return true;
    }
    if (s.phase === 'result' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.seats.every(k => s.ready[k])) { s.auto = null; s.round++; bjNewRound(s); }
      return true;
    }
    return false;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'dealer') {
      const live = s.seats.some(i => s.hands[i].some(h => bjTotal(h.cards).t <= 21 && !bjNatural(h)));
      if (s.hole) { s.hole = false; s.auto = 700; } // turn over the hidden card first
      else if (live && bjTotal(s.dealer).t < 17) { s.dealer.push(bjDraw(s)); s.auto = 700; }
      else bjSettle(s);
    } else if (s.phase === 'result') { s.round++; bjNewRound(s); }
  },
  view(s, me) {
    const playing = s.seats.includes(me), dealerShown = !s.dealer.length ? [] : s.hole ? [s.dealer[0], '??'] : s.dealer;
    const rows = [{ label: 'Dealer', cards: dealerShown, note: s.dealer.length ? (s.hole ? bjTotal([s.dealer[0]]).t : bjNote({ cards: s.dealer })) : '' }];
    for (const i of s.seats) {
      if (!s.hands[i]) rows.push({ label: s.names[i], seat: i, cards: [], mine: i === me, bet: s.bets[i] ?? 0, note: s.bets[i] != null ? `Bet ${s.bets[i]}` : 'Betting...' });
      else s.hands[i].forEach((h, k) => rows.push({
        label: s.names[i] + (s.hands[i].length > 1 ? ` (${k + 1})` : ''), seat: i, cards: h.cards, mine: i === me, bet: h.bet,
        note: h.result ?? bjNote(h), hl: s.phase === 'play' && s.turn === i && s.cur === k, net: h.net,
      }));
    }
    let buttons = [], status = null;
    let betting = null;
    if (s.phase === 'bet' && playing && s.bets[me] == null) { // the chip tray: tap chips to build the bet, then Deal
      betting = { chips: s.chips[me], last: Math.min(s.lastBet[me], s.chips[me]), min: BJ_MIN };
      status = 'Tap chips to bet, then Deal';
    } else if (s.phase === 'bet') status = playing ? 'Waiting for the others to bet...' : "You're out of chips";
    else if (s.phase === 'play' && s.turn === me) {
      const label = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split' };
      buttons = bjCan(s, me).map(t => ({ label: label[t], move: { t }, primary: t === 'stand' }));
      status = `You have ${bjNote(s.hands[me][s.cur])}`;
    } else if (s.phase === 'result') {
      if (playing && !s.ready[me]) buttons = [{ label: s.round + 1 >= s.rounds ? 'See results' : 'Next hand', move: { t: 'ready' }, primary: true }];
      status = playing ? bjSummary(s, me) : '';
    } else if (s.phase === 'dealer') status = 'Dealer plays';
    return {
      layout: 'bj',
      seats: s.names.map((_, i) => ({ score: `${s.chips[i]} chips`, tag: s.bets[i] != null ? `Bet ${s.hands[i]?.reduce((a, h) => a + h.bet, 0) || s.bets[i]}` : s.seats.includes(i) ? '' : 'Out' })),
      hand: [], handMode: 'none',
      center: [{ kind: 'rows', rows }],
      info: `Hand ${Math.min(s.round + 1, s.rounds)} of ${s.rounds}`,
      status, buttons, summary: null, betting,
      chips: s.chips[me],
    };
  },
  bot(s, i) {
    if (s.phase === 'bet') return { t: 'bet', n: Math.min(25, s.chips[i]) };
    if (s.phase === 'result') return { t: 'ready' };
    const can = bjCan(s, i), h = s.hands[i][s.cur], { t, soft } = bjTotal(h.cards);
    const up = Math.min(bjTotal([s.dealer[0]]).t, 11);
    if (can.includes('split') && 'A8'.includes(h.cards[0][0])) return { t: 'split' };
    if (can.includes('double') && !soft && (t === 11 || (t === 10 && up < 10) || (t === 9 && up >= 3 && up <= 6))) return { t: 'double' };
    const stand = soft ? t >= 19 || (t === 18 && up < 9) : t >= 17 || (t >= 13 && up <= 6) || (t === 12 && up >= 4 && up <= 6);
    return { t: stand ? 'stand' : 'hit' };
  },
};

function bjDraw(s) {
  if (!s.shoe.length) s.shoe = shuffle(newDeck(6), s.rnd);
  return s.shoe.pop();
}
function bjNewRound(s) {
  s.seats = s.names.map((_, i) => i).filter(i => s.chips[i] >= BJ_MIN); // who's still in
  if (s.round >= s.rounds || !s.seats.length) return bjOver(s);
  if (s.shoe.length < 80) s.shoe = shuffle(newDeck(6), s.rnd);
  s.phase = 'bet';
  s.bets = s.names.map(() => null);
  s.hands = s.names.map(() => null);
  s.ready = s.names.map(() => false);
  s.dealer = [];
  s.hole = true;
}
function bjDeal(s) {
  s.deals = (s.deals ?? 0) + 1;
  for (const i of s.seats) s.hands[i] = [{ cards: [], bet: s.bets[i] }];
  for (let k = 0; k < 2; k++) { for (const i of s.seats) s.hands[i][0].cards.push(bjDraw(s)); s.dealer.push(bjDraw(s)); }
  for (const i of s.seats) if (bjNatural(s.hands[i][0])) { s.hands[i][0].done = true; fx(s, 'bj', 'Blackjack!', i, true); }
  if ('AJQKT'.includes(s.dealer[0][0]) && bjTotal(s.dealer).t === 21) { s.hole = false; return bjSettle(s); } // the dealer peeks
  s.phase = 'play';
  s.turn = s.seats[0];
  s.cur = 0;
  bjNext(s);
}
// Moves on to the next hand still to play: this player's next split hand, or the next player, or the dealer.
function bjNext(s) {
  for (let k = s.seats.indexOf(s.turn); k < s.seats.length; k++) {
    const i = s.seats[k], c = s.hands[i].findIndex(h => !h.done);
    if (c >= 0) { s.turn = i; s.cur = c; return; }
  }
  s.phase = 'dealer';
  s.turn = null;
  s.auto = 600;
}
function bjCan(s, i) {
  const h = s.hands[i][s.cur], out = ['hit', 'stand'];
  if (h.cards.length === 2 && s.chips[i] >= h.bet) {
    out.push('double');
    if (s.hands[i].length === 1 && h.cards[0][0] === h.cards[1][0]) out.push('split');
  }
  return out;
}
const bjNote = h => { const { t, soft } = bjTotal(h.cards); return t > 21 ? 'Bust' : bjNatural(h) ? 'Blackjack!' : soft && t < 21 ? `${t - 10}/${t}` : `${t}`; };
function bjSettle(s) {
  const d = bjTotal(s.dealer).t, dbj = bjNatural({ cards: s.dealer });
  if (d > 21) fx(s, 'say', 'Dealer busts!', null);
  if (dbj) fx(s, 'say', 'Dealer has Blackjack', null, true);
  for (const i of s.seats) for (const h of s.hands[i]) {
    const t = bjTotal(h.cards).t, bj = bjNatural(h);
    const back = bj && !dbj ? h.bet * 2.5 : t > 21 ? 0 : dbj && !bj ? 0 : bj && dbj ? h.bet : d > 21 || t > d ? h.bet * 2 : t === d ? h.bet : 0;
    s.chips[i] += Math.floor(back);
    h.net = Math.floor(back) - h.bet;
    h.result = bj && !dbj ? `Blackjack! +${h.net}` : h.net > 0 ? `Win +${h.net}` : h.net === 0 ? 'Push' : t > 21 ? 'Bust' : 'Lose';
  }
  s.phase = 'result';
  s.ready = s.names.map(() => false);
  s.auto = 8000;
}
const bjSummary = (s, i) => { const net = s.hands[i].reduce((a, h) => a + h.net, 0); return net > 0 ? `You win ${net}` : net < 0 ? `You lose ${-net}` : 'Push'; };
function bjOver(s) {
  s.phase = 'done';
  const places = s.names.map((_, i) => i).sort((a, b) => s.chips[b] - s.chips[a]);
  s.over = { places, head: ['Chips'], rows: places.map(i => ({ seat: i, cells: [s.chips[i]] })), score: s.chips };
}
