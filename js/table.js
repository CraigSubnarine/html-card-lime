// Card Lime: runs one game at one table. Each game's rules are pure (js/hearts.js, ...); this adds the seats (you,
// friends in a room, computer players), asks computer players for their moves after a short think, and steps the rules
// on when they ask for a pause (a finished trick stays up a moment). The host's browser runs it; guests get views of it.
//
// A game is GAMES[id] = { id, name, min, max, bots, start(names, opts), waiting(s), apply(s, seat, move), advance(s),
// view(s, seat), bot(s, seat) }. waiting(s) lists the seats that may act now; apply returns false for an illegal move;
// s.auto (ms) asks for advance(s) after a pause; s.over = { places: [seats, best first] } ends the game.
// Optional: canAct(s, seat) for moves out of turn (a Kalooki call), interrupt(s, isBot) -> [seat, move] for a computer
// player's out-of-turn move, and delay(s) -> ms to think instead of the usual (so people have time to call).
const GAMES = {};
// A moment worth showing (a kick, Hang Jack, shooting the moon...): the screen plays each one once, as a call-out over
// the table. big: a big moment (bigger banner, a shake, a fanfare). Also carries reactions sent in rooms.
function fx(s, k, text, seat = null, big = false, extra = {}) {
  (s.fx ??= []).push({ id: (s.fxId = (s.fxId ?? 0) + 1), k, text, seat, big, ...extra });
  if (s.fx.length > 12) s.fx.shift();
}
const REACT_GAP = 1500; // ms between one player's reactions

function createTable(gameId, seats, opts = {}, onChange = () => {}) {
  const G = GAMES[gameId];
  let timer = null;
  const T = {
    G, seats, // [{ name, kind: 'me' | 'guest' | 'bot', id, away }]
    state: G.start(seats.map(s => s.name), opts),
    paused: false,
    speed: opts.speed ?? 1, // multiplies every wait: Fast cards 0.5, tests almost 0
    isBot: i => seats[i].kind === 'bot' || (!!seats[i].away && !G.real), // a friend who dropped out is played for until they're back
    act(i, move) {
      if (G.real) { // real cards: the host can tap for someone whose phone is asleep
        who();
        if (move?.t === 'for') return seats[i].kind === 'me' && !!seats[move.seat]?.away && T.act(move.seat, move.m);
      }
      if (T.state.over || !(G.canAct ? G.canAct(T.state, i) : G.waiting(T.state).includes(i)) || !G.apply(T.state, i, move)) return false;
      changed();
      return true;
    },
    view(i) {
      who();
      const s = T.state, v = G.view(s, i), w = G.waiting(s), asleep = G.real && seats[i].kind === 'me' ? w.find(k => k !== i && seats[k].away) : null;
      if (asleep != null && !v.betting) { // (your own bet first)
        v.status = `${seats[asleep].name}'s phone is asleep. Ask them, and tap for them.`;
        v.buttons.push(...G.view(s, asleep).buttons.filter(b => !b.amount).map(b => ({ label: `${seats[asleep].name}: ${b.label}`, move: { t: 'for', seat: asleep, m: b.move } })));
      }
      v.seats = v.seats.map((x, k) => ({ ...x, name: seats[k].name, bot: seats[k].kind === 'bot', away: !!seats[k].away, you: k === i, turn: w.includes(k) }));
      v.me = i;
      v.game = G.id;
      v.over = s.over ?? null;
      v.mine = w.includes(i); // it's this player's move
      v.fx = (s.fx ?? []).slice(-8);
      v.deal = s.deals ?? 0; // goes up with every deal, so the screen can animate it
      if (v.status == null) v.status = v.mine ? 'Your turn' : w.length === 1 ? `${seats[w[0]].name} is thinking...` : '';
      return v;
    },
    pump,
    // A reaction from a seat in a room (an index into the screen's own list, so nothing typed goes round).
    react(i, r) {
      const now = Date.now();
      if (!Number.isInteger(r) || r < 0 || r > 40 || now - (T.lastReact[i] ?? 0) < REACT_GAP) return;
      T.lastReact[i] = now;
      fx(T.state, 'react', '', i, false, { r });
      onChange(T);
    },
    lastReact: {},
    stop() { clearTimeout(timer); T.paused = true; },
    resume() { T.paused = false; pump(); },
  };
  function who() { if (G.real) T.state.gone = seats.map(s => s.kind === 'bot'); } // who has left for good
  function changed() { onChange(T); pump(); }
  // One timer at a time: the next computer move, or the rules' pause.
  function pump() {
    clearTimeout(timer);
    who();
    const s = T.state;
    if (T.paused || s.over) return;
    const extra = G.interrupt?.(s, T.isBot), b = extra ? extra[0] : G.waiting(s).find(T.isBot);
    if (b != null) {
      timer = setTimeout(() => {
        const now = extra ? G.interrupt(T.state, T.isBot) : null;
        if (T.paused || (extra ? now?.[0] !== b : !G.waiting(T.state).includes(b))) return pump();
        if (G.apply(T.state, b, now ? now[1] : G.bot(T.state, b))) changed(); else { console.error('bot move refused', G.id, b); pump(); }
      }, (['score', 'result'].includes(s.phase) ? 50 : G.delay?.(s) ?? 550 + Math.random() * 400) * T.speed); // (between hands: ready at once)
    } else if (s.auto != null) {
      timer = setTimeout(() => { if (T.state.auto != null) { G.advance(T.state); changed(); } }, s.auto * T.speed);
    }
  }
  return T;
}

// Plays a whole game with computer players only and no timers (tools/check.js). Returns the number of moves made.
function playOut(T, maxMoves = 20000, onMove = () => {}) {
  let moves = 0;
  while (!T.state.over && moves < maxMoves) {
    const s = T.state, w = T.G.waiting(s), extra = T.G.interrupt?.(s, () => true);
    if (extra || w.length) {
      const [seat, move] = extra ?? [w[0], T.G.bot(s, w[0])];
      if (!T.G.apply(s, seat, move)) throw new Error(`${T.G.id}: bot move refused: ${JSON.stringify(move)} in phase ${s.phase}`);
    } else if (s.auto != null) T.G.advance(s);
    else throw new Error(`${T.G.id}: stuck in phase ${s.phase}`);
    moves++;
    onMove(T);
  }
  return moves;
}
