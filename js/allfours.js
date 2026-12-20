// All Fours, Trinidad rules (pagat): 4 players, partners sit opposite (seats 0 and 2 against 1 and 3). Deal and play go
// anticlockwise, so the next player is the one on your right. Six cards each, and the next card turned up proposes
// trumps: an ace, six or jack "kicks" 1, 2 or 3 points to the dealer's team. The player on the dealer's right stands or
// begs; on a beg the dealer gives one point or runs the pack. Then six (or nine, or twelve) tricks, and points for High,
// Low, Jack (Hang Jack: 3 to the team that catches it) and Game, counted in that order. First team to 14.
const AF_GAME = { A: 4, K: 3, Q: 2, J: 1, T: 10 }; // card points towards Game
const afNext = i => (i + 3) % 4; // anticlockwise: the player on your right
const afTeamName = (s, t) => `${s.names[t]} & ${s.names[t + 2]}`;

GAMES.allfours = {
  id: 'allfours', name: 'All Fours', min: 4, max: 4, bots: true, teams: true,
  blurb: "Trinidad's own: kick, beg, hang jack. Partners, first to 14.",
  lengths: { short: 'First team to 7', standard: 'First team to 14' },
  options: [
    { id: 'mustBeg', label: 'Must beg with no trumps', on: true },
    { id: 'noUnder', label: 'No under-trumping', on: true },
    { id: 'kickWin', label: 'A kick can win the game', on: true },
    { id: 'tobago', label: 'Tobago kicks (the Two scores 2, not the Six)', on: false },
  ],
  rules: [
    'Four players in two teams: your partner sits opposite. Play goes <b>anticlockwise</b> (to your right). First team to 14 points wins.',
    'Everyone gets 6 cards and the next card is turned up: its suit is trumps. If it\'s an <b>Ace, Six or Jack</b>, the dealer\'s team "kicks" 1, 2 or 3 points.',
    'The player on the dealer\'s right <b>stands</b> (keeps those trumps) or <b>begs</b>. On a beg, the dealer either <b>gives one</b> (a point to the other team) or <b>runs the pack</b>: 3 more cards each and a new turn-up, again until the suit changes.',
    'The player on the dealer\'s right leads. Follow suit or play a trump; if you can\'t follow, play anything. When trumps are led you must play a trump if you have one. The highest trump wins, or else the highest card of the suit led.',
    'After the tricks: <b>High</b> (1) to the team dealt the highest trump, <b>Low</b> (1) to the team dealt the lowest, <b>Jack</b> (1) to the team that keeps the jack of trumps, or <b>Hang Jack</b> (3) to the team that catches it, and <b>Game</b> (1) to the team with the most points in its tricks: A 4, K 3, Q 2, J 1, 10 counts 10.',
    'Near the end, points count in the order High, Low, Jack, Game, so there\'s never a tie.',
    'House rules are in the room settings: must beg with no trumps, no under-trumping (once a trick is trumped, a lower trump only if you have nothing else), whether a kick can win, and Tobago kicks.',
  ],
  start(names, opts) {
    const o = Object.fromEntries(this.options.map(x => [x.id, opts[x.id] ?? x.on]));
    const s = { names, target: opts.length === 'short' ? 7 : 14, scores: [0, 0], dealer: Math.floor((opts.rnd ?? rand)() * 4), hand: 0, o, rnd: opts.rnd ?? rand, auto: null };
    afDeal(s);
    return s;
  },
  waiting(s) {
    if (s.phase === 'beg') return [afNext(s.dealer)];
    if (s.phase === 'give') return [s.dealer];
    if (s.phase === 'play') return [s.turn];
    if (s.phase === 'score') return [0, 1, 2, 3].filter(i => !s.ready[i]);
    return [];
  },
  apply(s, i, m) {
    const beggar = afNext(s.dealer);
    if (s.phase === 'beg' && i === beggar) {
      if (m.t === 'stand' && !afMustBeg(s, i)) { s.said[i] = 'Stands'; fx(s, 'say', 'I stand', i); afStartPlay(s); return true; }
      if (m.t === 'beg') { s.said[i] = 'Begs'; fx(s, 'say', 'I beg!', i); s.phase = 'give'; return true; }
      return false;
    }
    if (s.phase === 'give' && i === s.dealer) {
      if (m.t === 'give') { s.said[i] = 'Gives one'; fx(s, 'say', 'Take one!', i); afAdd(s, beggar % 2, 1, 'Take one'); if (!s.over) afStartPlay(s); return true; }
      if (m.t === 'run') { s.said[i] = 'Runs the pack'; fx(s, 'say', 'Run the pack!', i); afRun(s); return true; }
      return false;
    }
    if (s.phase === 'play' && m.t === 'play') {
      if (s.turn !== i || !afLegal(s, i).includes(m.c)) return false;
      s.hands[i] = without(s.hands[i], [m.c]);
      s.trick.push({ s: i, c: m.c });
      if (s.trick.length < 4) s.turn = afNext(i);
      else { s.phase = 'collect'; s.winner = trickWinner(s.trick, s.trump); s.auto = 1200; }
      return true;
    }
    if (s.phase === 'score' && m.t === 'ready') {
      s.ready[i] = true;
      if (s.ready.every(Boolean)) { s.auto = null; s.hand++; afDeal(s); }
      return true;
    }
    return false;
  },
  advance(s) {
    s.auto = null;
    if (s.phase === 'collect') {
      const w = s.winner, jack = s.trick.find(t => t.c === 'J' + s.trump);
      if (jack) { // the jack of trumps: kept by its own team, or hung by the other
        if (jack.s % 2 === w % 2) { s.jack = { team: w % 2, n: 1, label: 'Jack' }; fx(s, 'say', 'Jack safe', w); }
        else { s.jack = { team: w % 2, n: 3, label: 'Hang Jack!' }; fx(s, 'hang', 'HANG JACK!', w, true); }
      }
      s.won[w % 2].push(...s.trick.map(t => t.c));
      s.trick = [];
      s.turn = w;
      s.phase = 'play';
      if (!s.hands[0].length) afEndHand(s);
    } else if (s.phase === 'score') { s.ready.fill(true); s.hand++; afDeal(s); }
  },
  view(s, me) {
    const us = me % 2, them = 1 - us, legal = s.phase === 'play' && s.turn === me ? afLegal(s, me) : [];
    const beggar = afNext(s.dealer), sym = SUIT_SYM[s.trump];
    let status = null, buttons = [];
    if (s.phase === 'beg' && me === beggar) {
      status = `Trumps would be ${sym}. Stand or beg?`;
      if (!afMustBeg(s, me)) buttons.push({ label: 'Stand', move: { t: 'stand' }, primary: true });
      buttons.push({ label: 'Beg', move: { t: 'beg' } });
      if (afMustBeg(s, me)) status = `No ${SUIT_NAME[s.trump]} in your hand: you must beg`;
    } else if (s.phase === 'beg') status = `${s.names[beggar]} decides: stand or beg`;
    else if (s.phase === 'give' && me === s.dealer) {
      status = `${s.names[beggar]} begs. Give one point, or run the pack?`;
      buttons = [{ label: 'Give one', move: { t: 'give' }, primary: true }, { label: 'Run the pack', move: { t: 'run' } }];
    } else if (s.phase === 'give') status = `${s.names[beggar]} begs. ${s.names[s.dealer]} decides...`;
    else if (s.phase === 'collect') { const j = s.trick.find(t => t.c === 'J' + s.trump); status = `${s.names[s.winner]} takes the trick${j && j.s % 2 !== s.winner % 2 ? ': HANG JACK!' : ''}`; }
    const kick = s.kicks.length ? ` · Kicked ${s.kicks.join(', ')}` : '';
    return {
      layout: 'ring',
      seats: [0, 1, 2, 3].map(i => ({
        team: i % 2, score: `${s.scores[i % 2]} pts`, cards: s.hands[i].length, dealer: i === s.dealer,
        tag: s.said[i] ?? '', sub: i % 2 === us ? (i === me ? '' : 'Partner') : '',
      })),
      hand: s.hands[me].map(c => ({ c, ok: legal.includes(c) })),
      handMode: 'play',
      center: s.phase === 'beg' || s.phase === 'give'
        ? [{ kind: 'board', cards: s.turned.slice(-3), slots: Math.min(3, s.turned.length), pot: `Turned up: trumps ${sym}` }]
        : [{ kind: 'trick', cards: s.trick.map(t => ({ c: t.c, seat: t.s })), winner: s.phase === 'collect' ? s.winner : null }],
      info: `Trumps ${sym} · Us ${s.scores[us]}, them ${s.scores[them]} · to ${s.target}${kick}`,
      handNote: `Trumps ${sym}`,
      status, buttons,
      summary: s.phase === 'score' ? afSummary(s, me) : null,
    };
  },
  bot(s, i) {
    if (s.phase === 'score') return { t: 'ready' };
    const trumps = s.hands[i].filter(c => c[1] === s.trump), high = trumps.some(c => rankOf(c) >= 11);
    if (s.phase === 'beg') return { t: !afMustBeg(s, i) && ((trumps.length >= 2 && high) || trumps.length >= 3) ? 'stand' : 'beg' };
    if (s.phase === 'give') { // never hand the other team the game; keep a good hand
      const theirs = s.scores[1 - (s.dealer % 2)];
      return { t: theirs + 1 < s.target && trumps.length >= 2 && high ? 'give' : 'run' };
    }
    return { t: 'play', c: afBotPlay(s, i) };
  },
};

function afDeal(s) {
  s.dealer = afNext(s.dealer);
  s.got = [[], []]; // this hand's points by team, as labels
  s.kicks = [];
  afFresh(s);
}
// A fresh deal by the same dealer (also after running out of pack). Kick points already scored are kept.
function afFresh(s) {
  const d = shuffle(newDeck(), s.rnd);
  s.deals = (s.deals ?? 0) + 1;
  s.hands = [0, 1, 2, 3].map(() => sortCards(d.splice(0, 6)));
  s.deck = d;
  s.turned = [];
  s.trick = [];
  s.won = [[], []];
  s.said = [null, null, null, null];
  s.ready = [false, false, false, false];
  s.jack = null;
  s.phase = 'beg';
  afTurnUp(s);
}
// Turns up the next card: its suit proposes trumps, and an ace, six (or two in Tobago) or jack kicks for the dealer.
function afTurnUp(s) {
  const c = s.deck.pop();
  s.turned.push(c);
  s.trump = c[1];
  const kick = { A: 1, J: 3, [s.o.tobago ? '2' : '6']: 2 }[c[0]];
  if (kick) {
    s.kicks.push(`${cardName(c)} +${kick}`);
    fx(s, 'kick', `KICK! ${cardName(c)} +${kick}`, s.dealer, true);
    const t = s.dealer % 2;
    afAdd(s, t, s.o.kickWin ? kick : Math.min(kick, s.target - 1 - s.scores[t]), `Kick ${cardName(c)}`);
  }
}
// Run the pack: 3 more cards each and a new turn-up, again while the suit doesn't change. Out of cards: deal again.
function afRun(s) {
  const old = s.trump;
  while (!s.over) {
    if (s.deck.length < 13) { afFresh(s); s.said[s.dealer] = 'Ran out: new deal'; return; }
    for (let k = 0; k < 4; k++) { const i = (s.dealer + 3 * (k + 1)) % 4; s.hands[i] = sortCards([...s.hands[i], ...s.deck.splice(-3)]); }
    s.deals++;
    afTurnUp(s);
    if (s.trump !== old) break;
  }
  if (!s.over) afStartPlay(s);
}
function afStartPlay(s) {
  s.phase = 'play';
  s.turn = afNext(s.dealer);
  s.held = s.hands.map(h => [...h]); // who was dealt which trump: High, Low and Jack go by this
}
const afMustBeg = (s, i) => s.o.mustBeg && !s.hands[i].some(c => c[1] === s.trump);
function afAdd(s, team, n, label) {
  if (n <= 0 || s.over) return;
  s.scores[team] += n;
  s.got[team].push(`${label}${n > 1 ? ` (${n})` : ''}`);
  if (s.scores[team] >= s.target) afOver(s, team);
}
function afLegal(s, i) {
  const h = s.hands[i], T = s.trump;
  if (!s.trick.length) return h;
  const led = s.trick[0].c[1];
  let ok;
  if (led === T) { const tr = h.filter(c => c[1] === T); ok = tr.length ? tr : h; }
  else ok = h.some(c => c[1] === led) ? h.filter(c => c[1] === led || c[1] === T) : h; // follow suit or trump; can't follow: anything
  if (s.o.noUnder && led !== T) { // once trumped, no lower trump unless there's nothing else to play
    const top = Math.max(0, ...s.trick.filter(t => t.c[1] === T).map(t => rankOf(t.c)));
    if (top) { const fine = ok.filter(c => c[1] !== T || rankOf(c) > top); if (fine.length) ok = fine; }
  }
  return ok;
}
function afEndHand(s) {
  const T = s.trump, trumps = s.held.flatMap((h, i) => h.filter(c => c[1] === T).map(c => ({ c, i })));
  const lines = [];
  // High, Low, Jack, Game: in that order, so the first team to 14 wins.
  if (trumps.length) {
    const hi = trumps.reduce((a, b) => (rankOf(b.c) > rankOf(a.c) ? b : a)), lo = trumps.reduce((a, b) => (rankOf(b.c) < rankOf(a.c) ? b : a));
    afAdd(s, hi.i % 2, 1, `High ${cardName(hi.c)}`);
    afAdd(s, lo.i % 2, 1, `Low ${cardName(lo.c)}`);
  }
  if (s.jack) afAdd(s, s.jack.team, s.jack.n, s.jack.label);
  const game = s.won.map(cs => cs.reduce((a, c) => a + (AF_GAME[c[0]] ?? 0), 0));
  if (game[0] !== game[1]) afAdd(s, game[0] > game[1] ? 0 : 1, 1, 'Game');
  lines.push(`Game: ${game[0]} to ${game[1]}`);
  s.last = { game };
  if (s.over) return;
  s.phase = 'score';
  s.ready.fill(false);
  s.auto = 30000;
}
function afSummary(s, me) {
  const us = me % 2;
  return {
    title: `Trumps were ${SUIT_SYM[s.trump]}`,
    head: ['This hand', 'Total'],
    rows: [us, 1 - us].map(t => ({ seat: t === us ? me : (me + 1) % 4, name: t === us ? `You & ${s.names[(me + 2) % 4]}` : afTeamName(s, t), cells: [s.got[t].join(', ') || '-', s.scores[t]] })),
    note: `Game points: ${s.last.game[us]} to ${s.last.game[1 - us]}`,
    ready: s.ready[me],
  };
}
function afOver(s, team) {
  s.phase = 'done';
  s.auto = null;
  const places = [team, team + 2, 1 - team, 3 - team];
  s.over = {
    places, won: [team, team + 2], head: ['Points'],
    rows: [team, 1 - team].map(t => ({ seat: t, name: afTeamName(s, t), cells: [s.scores[t]] })),
    note: `Last points: ${s.got[team].join(', ')}`,
  };
}

// ---------- Computer player ----------
function afBotPlay(s, i) {
  const legal = afLegal(s, i), T = s.trump, jackT = 'J' + T, isT = c => c[1] === T, pts = c => AF_GAME[c[0]] ?? 0;
  if (legal.length === 1) return legal[0];
  if (!s.trick.length) { // lead: pull trumps with a strong hand, otherwise a cheap plain card
    const trumps = legal.filter(c => isT(c) && c !== jackT);
    if (legal.filter(isT).length >= 3 && trumps.length && rankOf(maxBy(trumps, rankOf)) >= 12) return maxBy(trumps, rankOf);
    const plain = legal.filter(c => !isT(c));
    return minBy(plain.length ? plain : legal, c => pts(c) * 3 + rankOf(c) + (c === jackT ? 50 : 0));
  }
  const w = trickWinner(s.trick, T), best = s.trick.find(t => t.s === w).c, led = s.trick[0].c[1];
  const beats = c => (isT(c) ? !isT(best) || rankOf(c) > rankOf(best) : !isT(best) && c[1] === led && c[1] === best[1] && rankOf(c) > rankOf(best));
  const last = s.trick.length === 3, onTable = s.trick.reduce((a, t) => a + pts(t.c) + (t.c === jackT ? 10 : 0), 0);
  if (w % 2 === i % 2 && (last || (isT(best) && rankOf(best) >= 13))) { // partner has it: feed points, keep trumps
    return maxBy(legal.filter(c => c !== jackT).length ? legal.filter(c => c !== jackT) : legal, c => pts(c) * 2 - (isT(c) ? 6 : 0) - rankOf(c) / 20);
  }
  const winners = legal.filter(beats);
  if (winners.length) {
    const cheap = minBy(winners, c => rankOf(c) + (isT(c) ? 15 : 0) + (c === jackT ? 40 : 0));
    if (onTable > 0 || last || !isT(cheap) || rankOf(cheap) <= 9) return cheap;
  }
  return minBy(legal, c => pts(c) * 3 + rankOf(c) + (isT(c) ? 15 : 0) + (c === jackT ? 50 : 0));
}
