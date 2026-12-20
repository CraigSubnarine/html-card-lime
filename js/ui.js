// Card Lime: screens, the table, taps, sound, saves, rooms and accounts. Every game draws through one table: seats round
// the felt, cards in the middle, your hand at the bottom and buttons for what you can do. The table only knows the
// view format from js/table.js, so a guest in a room needs nothing but the views the host sends.
// Anything a player typed (names) goes in with textContent only; cards are drawn from checked codes.
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const LIVE = ['allfours', 'hearts', 'spades', 'rummy', 'kalooki', 'holdem', 'draw', 'blackjack', 'well'];
const SOON = [];
const BOT_NAMES = ['Tanty', 'Boysie', 'Ravi', 'Shella', 'Uncle B', 'Keisha'];
const BOARD_WHAT = Object.fromEntries(LIVE.map(g => [g, g === 'blackjack' ? 'Best chips after the last hand' : 'Games won']));
const testSpeed = window.limeSpeed ?? 1; // (the playtest speeds everything up)
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');

const settings = { sound: store.get('lime-sound', true), fast: store.get('lime-fast', false) };
let save = store.get('lime-save', {}); // w_<game>: games won, bj: best blackjack chips, posted_<mode>: last posted
const session = (() => { try { return sessionStorage; } catch { return null; } })();
const myId = (() => { let id = session?.getItem('lime-id'); if (!id) { id = newId(); session?.setItem('lime-id', id); } return id; })(); // per tab, so a reload rejoins
let localName = store.get('lime-name', null);
if (!localName) { localName = `Player ${100 + Math.floor(Math.random() * 900)}`; store.set('lime-name', localName); }
const myName = () => (account.user && account.name) || localName;

const app = {
  mode: null, // 'solo' | 'host' | 'guest'
  game: store.get('lime-game', 'hearts'), length: store.get('lime-length', 'standard'), counts: store.get('lime-counts', {}),
  T: null, room: null, seats: [], playing: false, lobby: null,
  view: null, sel: new Set(), sortRank: false, overShown: null, gid: 0, keys: new Set(),
};

// ---------- Sound (starts on the first tap: phones block it before) ----------
let ac = null;
function audio() {
  if (!ac) try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  if (ac?.state === 'suspended') ac.resume().catch(() => {});
}
addEventListener('pointerdown', audio, true);
addEventListener('keydown', audio, true);
function tone(f, dur, type = 'sine', vol = 0.12, at = 0) {
  if (!ac || !settings.sound) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur);
}
let noiseBuf = null;
function noise(dur, vol, hp, at = 0) {
  if (!ac || !settings.sound) return;
  if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(ac.destination); s.start(t); s.stop(t + dur);
}
const sfx = {
  card: () => noise(0.07, 0.35, 1800),
  deal: () => { for (let k = 0; k < 4; k++) noise(0.05, 0.22, 2200, k * 0.06); },
  sweep: () => noise(0.18, 0.18, 900),
  turn: () => { tone(784, 0.1, 'sine', 0.1); tone(1175, 0.16, 'sine', 0.08, 0.09); },
  chip: () => { tone(2400, 0.05, 'triangle', 0.08); tone(3100, 0.06, 'triangle', 0.06, 0.05); },
  win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.22, 'triangle', 0.13, k * 0.11)),
  no: () => tone(160, 0.12, 'square', 0.05),
};

// ---------- Screens ----------
const nav = [];
const onTable = () => !$('table').hidden;
function showScreen(id, push = false) {
  const cur = [...document.querySelectorAll('.screen')].find(s => !s.hidden)?.id;
  if (push && cur && !$('ui').hidden) nav.push(cur);
  if (!push) nav.length = 0;
  $('ui').hidden = !id;
  $('ui').classList.toggle('over-table', onTable());
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  if (id) { $(id).scrollTop = 0; $(id).querySelector('.primary:not([hidden]), button:not([hidden])')?.focus({ preventScroll: true }); }
}
function back() {
  const to = nav.pop() ?? (onTable() ? (app.view?.over ? 'over' : 'pause') : 'main');
  showScreen(to, false);
  nav.length = 0;
}
function toMenu() {
  app.T?.stop();
  app.T = null;
  app.room = null;
  app.mode = null;
  app.playing = false;
  app.view = null;
  $('table').hidden = true;
  $('summary').hidden = true;
  $('banner').hidden = true;
  updateMain();
  showScreen('main');
}
function updateMain() {
  const wins = LIVE.filter(g => g !== 'blackjack').reduce((a, g) => a + (save[`w_${g}`] || 0), 0);
  $('mainWins').textContent = wins ? `Games won: ${wins}` : '';
}

function openGames() {
  const list = $('gameList');
  list.replaceChildren();
  for (const id of LIVE) {
    const G = GAMES[id], b = document.createElement('button');
    b.dataset.game = id;
    b.innerHTML = `<b>${G.name}</b><small>${G.min === G.max ? G.min : `${G.min}-${G.max}`} players</small><small>${G.blurb}</small>`; // game data only
    list.append(b);
  }
  for (const [name, blurb] of SOON) {
    const b = document.createElement('button');
    b.className = 'soon';
    b.disabled = true;
    b.innerHTML = `<b>${name}</b><small>Coming soon</small><small>${blurb}</small>`;
    list.append(b);
  }
  showScreen('games', true);
}
function soloCount() {
  const G = GAMES[app.game];
  return !G.bots ? 1 : Math.max(G.min, Math.min(G.max, app.counts[app.game] ?? (G.min === G.max ? G.min : Math.min(4, G.max))));
}
function openSetup(id) {
  if (id) { app.game = id; store.set('lime-game', id); }
  const G = GAMES[app.game];
  $('setupName').textContent = G.name.toUpperCase();
  $('setupBlurb').textContent = G.blurb;
  $('countRow').hidden = !G.bots || G.min === G.max;
  $('countText').textContent = `${soloCount()} players`;
  for (const b of document.querySelectorAll('[data-length]')) b.classList.toggle('on', b.dataset.length === app.length);
  $('lengthNote').textContent = G.lengths[app.length];
  $('optRows').replaceChildren(...(G.options ?? []).map(o => {
    const row = text('label', 'row'), box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.opt = o.id;
    box.checked = gameOpts()[o.id];
    row.append(text('span', '', o.label), box);
    return row;
  }));
  $('soloBtn').textContent = G.bots ? 'Play vs computer' : 'Play alone';
  if (id) showScreen('setup', true);
}
// This game's house rules: the defaults, changed by whatever was ticked last time.
const gameOpts = (id = app.game) => ({ ...Object.fromEntries((GAMES[id].options ?? []).map(o => [o.id, o.on])), ...(store.get('lime-opts', {})[id] ?? {}) });
const optsText = (id, o) => (GAMES[id].options ?? []).filter(x => o?.[x.id] != null && o[x.id] !== x.on).map(x => `${o[x.id] ? '' : 'not '}${x.label.toLowerCase()}`).join(', ');
function openRules(id = app.view?.game ?? app.game) {
  const G = GAMES[id];
  $('rulesName').textContent = G.name.toUpperCase();
  $('rulesList').innerHTML = G.rules.map(r => `<li>${r}</li>`).join(''); // game data only
  showScreen('rules', true);
}

// ---------- Playing: alone, hosting and joining ----------
const speed = () => (settings.fast ? 0.5 : 1) * testSpeed;
const botName = seats => BOT_NAMES.find(n => !seats.some(s => s.name === n)) ?? 'Computer';
function startTable(seats) {
  app.seats = seats;
  app.sel.clear();
  app.gid++;
  app.overShown = null;
  app.T = createTable(app.game, seats, { ...gameOpts(), length: app.length, speed: speed() }, onTableChange);
  app.T.gid = `${myId}-${app.gid}`;
  $('summary').hidden = true;
  showTable();
  onTableChange();
  app.T.pump();
}
function startSolo() {
  app.mode = 'solo';
  const seats = [{ name: myName(), kind: 'me', id: myId }];
  while (seats.length < soloCount()) seats.push({ name: botName(seats), kind: 'bot' });
  startTable(seats);
}
// The host's table changed: draw it here and send every guest their own view.
function onTableChange() {
  const T = app.T;
  if (!T) return;
  if (app.mode === 'host') {
    for (const [k, s] of T.seats.entries()) if (s.kind === 'guest') app.room.view(s.id, { ...T.view(k), gid: T.gid }).catch(() => {});
  }
  render({ ...T.view(0), gid: T.gid });
}
function showTable() {
  $('table').hidden = false;
  showScreen(null);
}

async function startHost() {
  const code = newCode(), G = GAMES[app.game], btn = document.querySelector('[data-action=host]');
  btn.disabled = true;
  btn.textContent = 'Opening the room...';
  try {
    app.room = await hostRoom(code, myId, myName(), {
      join: guestJoins, sync: guestSync, move: (id, m) => { const k = app.seats.findIndex(s => s.id === id); if (k >= 0 && app.T) app.T.act(k, m); },
      gone: guestGone, back: id => { const s = app.seats.find(x => x.id === id); if (s) { s.away = false; seatsChanged(); } },
    });
  } catch (e) { banner(e.message, 'OK'); return; } finally { btn.disabled = false; btn.textContent = 'Host a room'; }
  app.mode = 'host';
  app.code = code;
  app.seats = [{ name: myName(), kind: 'me', id: myId }];
  app.playing = false;
  if (G.bots && G.min === G.max) while (app.seats.length < G.min) app.seats.push({ name: botName(app.seats), kind: 'bot' }); // friends replace them as they join
  showLobby();
}
function lobbyData() {
  return { game: app.game, length: app.length, opts: gameOpts(), code: app.code, playing: app.playing, seats: app.seats.map(s => ({ name: s.name, bot: s.kind === 'bot', away: !!s.away, id: s.id ?? null, host: s.kind === 'me' })) };
}
// A guest says hello: back to their own seat, a free seat, or a computer player's seat. Returns why not, or null.
function guestJoins(id, name) {
  const G = GAMES[app.game], seats = app.seats;
  let k = seats.findIndex(s => s.id === id);
  if (k < 0 && !app.playing && seats.length < G.max) { seats.push({ name, kind: 'guest', id }); k = seats.length - 1; }
  if (k < 0) k = seats.findIndex(s => s.kind === 'bot');
  if (k < 0) return app.playing ? 'That game has already started. Try again when it ends.' : 'That room is full.';
  seats[k] = { name, kind: 'guest', id };
  if (app.T) app.T.state.names[k] = name;
  seatsChanged();
  return null;
}
function guestSync(id) {
  app.room.lobby(lobbyData());
  const k = app.seats.findIndex(s => s.id === id);
  if (app.playing && app.T && k >= 0) app.room.view(id, { ...app.T.view(k), gid: app.T.gid }).catch(() => {});
}
function guestGone(id, forGood) {
  const k = app.seats.findIndex(s => s.id === id);
  if (k < 0) return;
  if (forGood && !app.playing) app.seats.splice(k, 1);
  else if (forGood) app.seats[k] = { name: app.seats[k].name, kind: 'bot' }; // a computer player finishes their game
  else app.seats[k].away = true;
  seatsChanged(); // (app.seats is the table's own seat list, so the table sees the change)
}
function seatsChanged() {
  if (app.mode !== 'host') return;
  app.room.lobby(lobbyData());
  if (app.T && app.playing) { app.T.pump(); onTableChange(); }
  showLobby(false);
}
function deal() {
  const G = GAMES[app.game];
  while (app.seats.length < G.min) app.seats.push({ name: botName(app.seats), kind: 'bot' });
  app.playing = true;
  startTable(app.seats);
  app.room.lobby(lobbyData());
}
function backToRoom() {
  app.T?.stop();
  app.T = null;
  app.playing = false;
  app.seats = app.seats.filter(s => s.kind !== 'guest' || !s.away);
  $('table').hidden = true;
  app.room.lobby(lobbyData());
  showLobby();
}

const currentScreen = () => [...document.querySelectorAll('.screen')].find(s => !s.hidden)?.id;
// Draws the room's seats. go: also switch to it (otherwise it only updates, so a guest reading Settings stays there).
function showLobby(go = true) {
  const host = app.mode === 'host', d = host ? lobbyData() : app.lobby;
  if (!d) return;
  const G = GAMES[d.game];
  $('lobbyName').textContent = G.name.toUpperCase();
  $('code').textContent = d.code;
  $('shareBtn').hidden = !host;
  const house = optsText(d.game, d.opts);
  $('lobbyNote').textContent = `${G.lengths[d.length]}.${house ? ` House rules changed: ${house}.` : ''} ${host ? `Friends tap Join a room and type the code.${G.bots ? ' Empty seats get computer players.' : ''}` : ''}`;
  const list = $('seatList');
  list.replaceChildren(...d.seats.map((s, k) => {
    const li = document.createElement('li'), n = document.createElement('span'), w = document.createElement('span');
    n.className = 'n'; n.textContent = s.name; // player input: text only
    w.className = 'k'; w.textContent = s.id === myId ? (host ? 'You · host' : 'You') : s.host ? 'Host' : s.bot ? 'Computer' : s.away ? 'Away' : 'Friend';
    li.append(n, w);
    if (host && s.bot) { const x = document.createElement('button'); x.textContent = '×'; x.dataset.drop = k; x.setAttribute('aria-label', `Remove ${s.name}`); li.append(x); }
    return li;
  }));
  $('addBotBtn').hidden = !host || !G.bots || d.seats.length >= G.max;
  $('dealBtn').hidden = !host;
  $('lobbyWait').hidden = host;
  $('lobbyWait').textContent = d.playing ? 'A game is on: you\'ll join at the next deal.' : 'Waiting for the host to deal...';
  $('lobbyLeave').textContent = host ? 'Close the room' : 'Leave room';
  if (go && $('lobby').hidden) showScreen('lobby');
}

async function joinGo() {
  const code = cleanCode($('codeInput').value);
  if (code.length !== 4) { $('joinErr').textContent = 'The code is 4 letters.'; return; }
  $('joinErr').textContent = 'Joining...';
  try {
    app.room = await joinRoom(code, myId, myName(), {
      lobby: d => {
        app.lobby = d;
        const back = !d.playing && (!onTable() || app.view?.over); // the game ended: back to the room
        if (back && onTable()) { $('table').hidden = true; $('summary').hidden = true; }
        showLobby(back && ['join', 'over', 'lobby'].includes(currentScreen()));
      },
      view: v => { if (app.mode !== 'guest') return; if (!onTable() || v.gid !== app.view?.gid) { app.sel.clear(); showTable(); } render(v); },
      host: here => banner(here ? null : 'The host has dropped out. Waiting for them to come back...'),
      closed: reason => { toMenu(); banner(reason, 'OK'); },
    });
  } catch (e) { $('joinErr').textContent = e.message; return; }
  app.mode = 'guest';
  app.code = code;
  $('joinErr').textContent = '';
  if (!app.lobby) { app.lobby = { game: 'hearts', length: 'standard', code, seats: [], playing: false }; }
  if (!onTable()) showLobby(true);
}
function banner(text, button = 'Leave') {
  $('banner').hidden = !text;
  $('bannerText').textContent = text ?? '';
  $('bannerBtn').textContent = button;
}
function leaveTable() {
  if (app.mode === 'host') app.room?.close();
  if (app.mode === 'guest') app.room?.leave();
  toMenu();
}
function share() {
  const url = `${location.origin}${location.pathname}?room=${app.code}`, text = `Come play ${GAMES[app.game].name} in Card Lime. Room code ${app.code}`;
  if (navigator.share) navigator.share({ title: 'Card Lime', text, url }).catch(() => {});
  else navigator.clipboard?.writeText(`${text}: ${url}`).then(() => { $('shareBtn').textContent = 'Link copied'; setTimeout(() => { $('shareBtn').textContent = 'Share the room'; }, 2000); }, () => {});
}

// Your move: the host's table takes it straight away; a guest sends it to the host.
function send(move) {
  if (app.mode === 'guest') app.room.move(move);
  else if (app.T && !app.T.act(0, move)) sfx.no();
}

// ---------- Drawing the table ----------
const CARD_RE = /^([2-9TJQKA][SHDCshdc]|\*[1-4])$/; // (lowercase suits and jokers: Kalooki's two packs)
function cardEl(c, tag = 'div', extra = '') {
  const el = document.createElement(tag);
  if (!CARD_RE.test(c)) { el.className = `card back ${extra}`; return el; }
  el.dataset.c = c;
  if (isJoker(c)) {
    el.className = `card joker ${extra}`;
    el.dataset.s = '★';
    el.innerHTML = '<span class="r">JOKER</span><span class="b">★</span>';
    el.setAttribute('aria-label', 'Joker');
    return el;
  }
  const su = suitOf(c);
  el.className = `card ${isRed(c) ? 'red' : ''} ${'JQK'.includes(c[0]) ? 'face' : ''} ${extra}`;
  el.dataset.s = SUIT_SYM[su];
  el.innerHTML = `<span class="r">${rankText(c)}</span><span class="s">${SUIT_SYM[su]}</span><span class="b">${'JQK'.includes(c[0]) ? c[0] : SUIT_SYM[su]}</span>`;
  el.setAttribute('aria-label', `${rankText(c)} of ${SUIT_NAME[su]}`);
  return el;
}
const text = (tag, cls, t) => { const el = document.createElement(tag); el.className = cls; el.textContent = t ?? ''; return el; };
const rel = (v, seat) => (seat - v.me + v.seats.length) % v.seats.length;
// Where seat k (counted clockwise from you) sits: from your left, over the top, to your right.
function angleOf(v, r) {
  if (r === 0) return 270;
  const m = v.seats.length - 1, j = r - 1;
  return m === 1 ? 90 : m === 2 ? [150, 30][j] : 180 - (j * 180) / (m - 1);
}

function render(v) {
  const prev = app.view;
  const before = snapshot();
  app.view = v;
  const handCodes = v.hand.map(h => h.c);
  for (const c of [...app.sel]) if (!handCodes.includes(c)) app.sel.delete(c);
  if (prev && (prev.handMode !== v.handMode || prev.game !== v.game || prev.gid !== v.gid)) app.sel.clear();
  if (v.handMode === 'play' && app.sel.size > 1) app.sel.clear();

  $('info').textContent = v.info ?? '';
  $('roomTag').hidden = app.mode === 'solo';
  $('roomTag').textContent = app.code ?? '';
  $('felt').className = v.layout;
  drawSeats(v);
  drawCenter(v);
  drawHand(v);
  drawButtons(v);
  const out = v.out && app.mode !== 'solo';
  const teach = v.mine && v.handMode === 'play' && !app.sel.size && !store.get('lime-taught', false) ? ' · Tap a card, then tap it again to play it' : ''; // once, until the first card played
  $('status').textContent = out ? `You're out in ${ordinal(v.out)} place. Watching to the end.` : (v.status ?? '') + teach;
  $('status').classList.toggle('mine', !!v.mine);
  const me = v.seats[v.me];
  $('handNote').textContent = [me.score, me.sub, me.dealer ? 'Dealer' : '', v.handNote].filter(Boolean).join(' · ');
  drawSummary(v);
  layout();
  animate(prev, v, before);
  if (v.mine && !prev?.mine) sfx.turn();
  if (v.over && app.overShown !== v.gid) { app.overShown = v.gid; setTimeout(() => showOver(v), 900 * testSpeed); }
  else if (v.out && app.mode === 'solo' && app.overShown !== v.gid) { app.overShown = v.gid; app.T.stop(); setTimeout(() => showOver(v), 1200 * testSpeed); }
}

function drawSeats(v) {
  const box = $('seats');
  box.replaceChildren();
  for (let r = 1; r < v.seats.length; r++) {
    const k = (v.me + r) % v.seats.length, s = v.seats[k], el = document.createElement('div');
    el.className = `seat${s.turn ? ' turn' : ''}${s.dim ? ' dim' : ''}`;
    el.dataset.seat = k;
    if (s.dealer) el.append(text('span', 'badge', 'D'));
    el.append(text('div', 'nm', s.name));
    const who = [s.away ? 'away' : s.bot ? 'computer' : '', typeof s.cards === 'number' && s.cards > 0 && v.layout === 'top' ? `${s.cards} cards` : ''].filter(Boolean).join(' · ');
    if (who) el.append(text('div', 'who', who));
    if (s.score) el.append(text('div', 'sc', s.score));
    if (s.sub) el.append(text('div', 'sub', s.sub));
    if (Array.isArray(s.cards) || (s.cards > 0 && v.layout !== 'top')) {
      const mini = text('div', `mini${Array.isArray(s.cards) ? ' up' : ''}`);
      const cs = Array.isArray(s.cards) ? s.cards : Array(Math.min(s.cards, 5)).fill('??');
      for (const c of cs) mini.append(cardEl(c, 'div', 'small'));
      el.append(mini);
    }
    if (s.tag) el.append(text('span', 'tag', s.tag));
    box.append(el);
  }
}

function drawCenter(v) {
  const box = $('center');
  box.replaceChildren();
  app.centerMoves = [];
  const keys = new Set();
  const key = (el, k) => { el.dataset.k = k; if (!app.keys.has(k)) el.classList.add('fresh'); keys.add(k); };
  for (const item of v.center) {
    if (item.kind === 'trick') {
      const t = text('div', 'trick');
      item.cards.forEach((x, n) => {
        const el = cardEl(x.c), a = (angleOf(v, rel(v, x.seat)) * Math.PI) / 180;
        el.style.marginLeft = `calc(var(--tw) * ${(-0.5 + Math.cos(a) * 1.1).toFixed(3)})`;
        el.style.marginTop = `calc(var(--tw) * ${(-0.71 - Math.sin(a) * 0.98).toFixed(3)})`;
        el.style.zIndex = n;
        el.dataset.from = x.seat;
        if (item.winner === x.seat) el.classList.add('win');
        key(el, `t:${x.c}`);
        t.append(el);
      });
      box.append(t);
    } else if (item.kind === 'board') {
      const b = text('div', 'board');
      for (let n = 0; n < (item.slots ?? 5); n++) {
        const c = item.cards[n];
        if (!c) { b.append(text('div', 'slot')); continue; }
        const el = cardEl(c, 'div', item.win?.includes(c) ? 'win' : '');
        key(el, `b:${c}`);
        b.append(el);
      }
      box.append(b, text('div', 'pot', item.pot));
    } else if (item.kind === 'rows') {
      const rows = text('div', 'rows');
      item.rows.forEach((r, n) => {
        const row = text('div', `crow${r.hl ? ' hl' : ''}${r.mine ? ' mine' : ''}`), lab = text('div', 'lab', r.label), cs = text('div', 'cs');
        if (r.note != null && r.note !== '') lab.append(text('small', '', String(r.note)));
        r.cards.forEach((c, j) => { const el = cardEl(c); key(el, `r:${r.label}:${j}:${c}`); cs.append(el); });
        row.append(lab, cs);
        rows.append(row);
      });
      box.append(rows);
    } else if (item.kind === 'piles') {
      const p = text('div', 'piles');
      for (const pile of item.piles) {
        const b = document.createElement('button');
        b.className = `pile${pile.move ? ' go' : ''}`;
        b.disabled = !pile.move;
        if (pile.move) { b.dataset.mi = app.centerMoves.length; app.centerMoves.push(pile.move); }
        const face = pile.top ? cardEl(pile.top) : pile.back ? cardEl('??') : text('div', 'empty');
        if (pile.top) key(face, `p:${pile.top}`);
        b.append(face, text('span', '', pile.label));
        p.append(b);
      }
      box.append(p);
    } else if (item.kind === 'melds') {
      const m = text('div', 'melds');
      for (const meld of item.melds) {
        const b = document.createElement('button');
        b.className = 'meld';
        b.dataset.meld = meld.k;
        b.disabled = !meld.move;
        b.setAttribute('aria-label', `Meld ${meld.cards.map(cardName).join(' ')}`);
        for (const c of meld.cards) { const el = cardEl(c); key(el, `m:${c}`); b.append(el); }
        m.append(b);
      }
      box.append(m);
    }
  }
  app.keys = keys;
}

function handOrder(v) {
  const cs = v.hand.map(h => h.c);
  return v.sortable && app.sortRank ? byRank(cs, true) : cs;
}
function drawHand(v) {
  const box = $('hand'), info = Object.fromEntries(v.hand.map(h => [h.c, h])), old = new Set([...box.children].map(e => e.dataset.c));
  box.replaceChildren();
  box.classList.toggle('turn', !!v.mine && v.handMode === 'play');
  for (const c of handOrder(v)) {
    const h = info[c], el = cardEl(c, 'button');
    if (app.sel.has(c)) el.classList.add('sel');
    if (!h.ok) el.classList.add('no');
    if (h.got) el.classList.add('got');
    if (h.win) el.classList.add('win');
    if (!old.has(c)) el.classList.add('fresh');
    el.disabled = v.handMode === 'none';
    box.append(el);
  }
  markMelds(v);
}
// With one card picked in rummy, the melds it can go on light up.
function markMelds(v) {
  const sel = [...app.sel];
  for (const b of document.querySelectorAll('.meld')) {
    const meld = v.center.find(i => i.kind === 'melds')?.melds.find(m => m.k === +b.dataset.meld);
    b.classList.toggle('fits', !!meld?.move && sel.length === 1 && !!GAMES[v.game].valid?.('layoff', sel, { ...v, center: [null, { melds: [meld] }] }));
  }
}
function drawButtons(v) {
  const box = $('buttons');
  box.replaceChildren();
  const sel = handOrder(v).filter(c => app.sel.has(c));
  v.buttons.forEach((b, n) => {
    const el = document.createElement('button');
    el.textContent = b.label;
    el.dataset.bi = n;
    el.className = [b.primary && 'primary', b.num && 'num'].filter(Boolean).join(' ');
    if (b.pick === 'valid') el.disabled = !GAMES[v.game].valid?.(b.move.t, sel, v);
    else if (b.pick != null) el.disabled = sel.length !== b.pick;
    box.append(el);
  });
  if (v.sortable && v.hand.length) { // (sorting is just for you: it never goes to the table)
    const s = text('button', 'num', app.sortRank ? 'By suit' : 'By rank');
    s.id = 'sortBtn';
    s.setAttribute('aria-label', app.sortRank ? 'Sort your cards by suit' : 'Sort your cards by rank');
    box.append(s);
  }
}
function drawSummary(v) {
  const sm = v.summary;
  $('summary').hidden = !sm || !$('ui').hidden;
  if (!sm) return;
  $('sumTitle').textContent = sm.title;
  const t = $('sumTable');
  t.replaceChildren();
  const head = document.createElement('tr');
  for (const h of ['', ...sm.head]) head.append(text('th', '', h));
  t.append(head);
  for (const r of sm.rows) {
    const tr = document.createElement('tr');
    if (r.seat === v.me) tr.className = 'me';
    tr.append(text('td', '', r.name ?? v.seats[r.seat].name));
    for (const c of r.cells) tr.append(text('td', '', String(c)));
    t.append(tr);
  }
  $('sumNote').textContent = sm.note ?? '';
  $('sumBtn').hidden = sm.ready;
  $('sumWait').hidden = !sm.ready;
}

// Sizes: the hand fills the width (two rows when long on a narrow screen); table cards fit the space between seats.
function layout() {
  const v = app.view;
  if (!v || !onTable()) return;
  const hand = $('hand'), n = v.hand.length, W = hand.clientWidth - 12;
  const rows = n > 8 && W < 600 && innerHeight > 520 ? (n > 16 ? 3 : 2) : 1, per = Math.max(1, Math.ceil(n / rows)); // (a phone held sideways has no height for two)
  const cw = Math.max(34, Math.min(80, innerHeight * (rows > 2 ? 0.065 : rows > 1 ? 0.085 : 0.12), Math.floor((W - (per - 1) * 4) / per)));
  document.documentElement.style.setProperty('--cw', `${cw}px`);
  const felt = $('felt'), FW = felt.clientWidth, FH = felt.clientHeight, center = $('center');
  let tw;
  if (v.layout === 'top') {
    felt.style.setProperty('--seatsH', `${$('seats').offsetHeight + 8}px`);
    center.removeAttribute('style');
    tw = Math.max(34, Math.min(62, FW / 7.2));
  } else {
    const compact = FH < 300;
    felt.classList.toggle('compact', compact);
    const els = [...$('seats').children], sw = FW < 420 ? 84 : 100;
    let top = 6, left = 6, right = 6, below = 6;
    const ring = v.layout === 'ring' || FW > FH * 1.8, cy = ring ? FH / 2 : FH * 0.36; // (a wide, short table: everyone round the sides)
    for (const el of els) {
      el.style.width = `${sw}px`;
      const r = rel(v, +el.dataset.seat), a = (angleOf(v, r) * Math.PI) / 180, sh = el.offsetHeight;
      const x = FW / 2 + (FW / 2 - sw / 2 - 6) * Math.cos(a), y = cy - (cy - sh / 2 - 6) * Math.sin(a);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      if (ring && Math.abs(Math.cos(a)) > 0.9) { if (x < FW / 2) left = Math.max(left, x + sw / 2 + 6); else right = Math.max(right, FW - (x - sw / 2) + 6); }
      else if (ring) top = Math.max(top, y + sh / 2 + 6);
      else below = Math.max(below, y + sh / 2 + 6);
    }
    if (!ring) top = below;
    Object.assign(center.style, { left: `${left}px`, right: `${right}px`, top: `${top}px`, bottom: '6px' });
    const cW = FW - left - right, cH = FH - top - 6;
    tw = v.layout === 'ring' ? Math.min(cW / 3.5, cH / 3.6) : compact ? Math.min((cW - 110) / 5.3, (cH - 4) / 1.45) : Math.min((cW - 24) / 5.3, (cH - 30) / 1.45);
    tw = Math.max(30, Math.min(76, tw));
  }
  document.documentElement.style.setProperty('--tw', `${Math.floor(tw)}px`);
}
addEventListener('resize', layout);

// ---------- Motion: cards fly in from whoever played them; a won trick sweeps to its winner ----------
function snapshot() {
  const out = { hand: {}, seats: {}, trick: [] };
  for (const el of document.querySelectorAll('#hand .card')) out.hand[el.dataset.c] = el.getBoundingClientRect();
  for (const el of document.querySelectorAll('#seats .seat')) out.seats[el.dataset.seat] = el.getBoundingClientRect();
  for (const el of document.querySelectorAll('.trick .card')) out.trick.push({ c: el.dataset.c, rect: el.getBoundingClientRect() });
  return out;
}
const T_ = ms => ms * Math.min(1, testSpeed * 4);
function flyFrom(el, from) {
  if (!from) return;
  const to = el.getBoundingClientRect(), dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2);
  el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(.6)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: T_(260), easing: 'cubic-bezier(.2,.8,.3,1)' });
}
function animate(prev, v, before) {
  let played = false;
  for (const el of document.querySelectorAll('#center .fresh')) {
    played = true;
    const seat = el.dataset.from;
    if (seat != null) flyFrom(el, +seat === v.me ? before.hand[el.dataset.c] : before.seats[seat]);
    else el.animate([{ transform: 'translateY(-18px) scale(.85)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T_(240), easing: 'ease-out' });
  }
  const prevTrick = prev?.center.find(i => i.kind === 'trick');
  if (prevTrick?.winner != null && !v.center.find(i => i.kind === 'trick')?.cards.length && prev.gid === v.gid) { // the trick was taken
    const target = document.querySelector(`#seats [data-seat="${prevTrick.winner}"]`)?.getBoundingClientRect() ?? $('handNote').getBoundingClientRect();
    for (const t of before.trick) {
      const el = cardEl(t.c);
      Object.assign(el.style, { left: `${t.rect.left}px`, top: `${t.rect.top}px`, width: `${t.rect.width}px`, height: `${t.rect.height}px` });
      $('fx').append(el);
      const dx = target.left + target.width / 2 - (t.rect.left + t.rect.width / 2), dy = target.top + target.height / 2 - (t.rect.top + t.rect.height / 2);
      el.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(.3)`, opacity: 0 }], { duration: T_(380), easing: 'ease-in' }).onfinish = () => el.remove();
    }
    sfx.sweep();
  }
  const fresh = [...document.querySelectorAll('#hand .fresh')];
  if (fresh.length > 2 || !prev || prev.gid !== v.gid) { fresh.forEach((el, k) => el.animate([{ transform: 'translateY(30px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T_(260), delay: T_(k * 30), fill: 'backwards', easing: 'ease-out' })); if (fresh.length) sfx.deal(); }
  else if (played) sfx.card();
  if (prev && v.seats.some((s, k) => s.tag !== prev.seats[k]?.tag && /^(Bet|Call|Raise|All in)/.test(s.tag ?? ''))) sfx.chip();
}

// ---------- Game over ----------
async function showOver(v) {
  const G = GAMES[v.game];
  if (!onTable() || app.view?.gid !== v.gid) return;
  $('summary').hidden = true;
  const place = v.over ? v.over.places.indexOf(v.me) + 1 : v.out;
  const teams = !!v.over?.won, won = teams ? v.over.won.includes(v.me) : place === 1;
  $('overTitle').textContent = won ? (teams ? 'YOUR TEAM WINS!' : 'YOU WIN!') : teams ? 'THEY WIN THIS ONE' : `${ordinal(place).toUpperCase()} PLACE`;
  const t = $('overTable');
  t.replaceChildren();
  if (v.over) {
    const head = document.createElement('tr');
    for (const h of ['', ...v.over.head]) head.append(text('th', '', h));
    t.append(head);
    for (const r of v.over.rows) {
      const tr = document.createElement('tr');
      if (r.seat === v.me || (teams && r.seat % 2 === v.me % 2)) tr.className = 'me';
      tr.append(text('td', '', r.name ?? v.seats[r.seat].name));
      for (const c of r.cells) tr.append(text('td', '', String(c)));
      t.append(tr);
    }
  }
  $('overNote').textContent = v.over?.note ?? "You're out of chips.";
  // Your result: a win (or your blackjack chips) goes on your record and, signed in, the leaderboard.
  let score = null;
  if (v.game === 'blackjack' && v.over) { const chips = v.over.score[v.me]; save.bj = Math.max(save.bj || 0, chips); score = save.bj; $('overWins').textContent = `You finished with ${chips} chips. Best: ${save.bj}`; }
  else if (won) { save[`w_${v.game}`] = (save[`w_${v.game}`] || 0) + 1; score = save[`w_${v.game}`]; }
  if (v.game !== 'blackjack') $('overWins').textContent = `${G.name} games won: ${save[`w_${v.game}`] || 0}`;
  store.set('lime-save', save);
  if (won) sfx.win();
  const guest = app.mode === 'guest';
  $('againBtn').hidden = guest;
  $('overWait').hidden = !guest;
  $('overMenu').textContent = guest ? 'Leave room' : app.mode === 'host' ? 'Back to the room' : 'Main menu';
  $('overRank').textContent = '';
  showScreen('over');
  if (score != null) postScore(v.game, score);
  else if (account.user) showRank(v.game);
}
async function postScore(mode, score) {
  if (!account.user) return;
  $('overRank').textContent = 'Posting...';
  if (score > (save[`posted_${mode}`] || 0)) { save[`posted_${mode}`] = score; store.set('lime-save', save); }
  const ok = await account.post(score, mode);
  syncSave();
  if (!ok) { $('overRank').textContent = "Offline: it'll post next time you're connected."; return; }
  showRank(mode);
}
async function showRank(mode) {
  const me = await account.standing(mode);
  if (!$('over').hidden && me) $('overRank').textContent = `Leaderboard: #${me.rank} of ${me.of}`;
  else if (!$('over').hidden) $('overRank').textContent = '';
}

// ---------- Accounts and the leaderboard ----------
let syncedFor = null;
const account = createArcade('html-card-lime', acct => {
  const inn = !!acct.user;
  for (const el of document.querySelectorAll('.signin')) el.hidden = inn || !acct.online;
  for (const el of document.querySelectorAll('.acct')) el.hidden = !inn;
  for (const el of document.querySelectorAll('.acctName')) el.textContent = acct.name ?? ''; // player input: text only
  $('nameRow').hidden = $('nameInput').hidden = inn;
  $('nameNote').textContent = inn ? 'At the table you use your leaderboard name.' : 'Shown at the table to the others in a room.';
  if (inn && syncedFor !== acct.user.id) { syncedFor = acct.user.id; syncSave(); }
});
// Merges this device's record with the cloud save, and posts any best this device has that the board doesn't.
async function syncSave() {
  save = await account.sync(save, mergeMax);
  store.set('lime-save', save);
  for (const mode of LIVE) {
    const best = mode === 'blackjack' ? save.bj || 0 : save[`w_${mode}`] || 0;
    if (best > (save[`posted_${mode}`] || 0)) { save[`posted_${mode}`] = best; account.post(best, mode); }
  }
  store.set('lime-save', save);
  updateMain();
}
let boardMode = 'hearts';
async function openBoard(mode = boardMode) {
  boardMode = mode;
  if ($('board').hidden) showScreen('board', true);
  const tabs = $('boardTabs');
  tabs.replaceChildren(...LIVE.map(g => { const b = text('button', g === mode ? 'on' : '', GAMES[g].name); b.dataset.board = g; return b; }));
  $('boardWhat').textContent = BOARD_WHAT[mode];
  $('boardList').replaceChildren();
  $('boardYou').textContent = 'Loading...';
  const [rows, me] = await Promise.all([account.top(mode), account.standing(mode)]);
  if ($('board').hidden || boardMode !== mode) return;
  if (!rows) { $('boardYou').textContent = "Couldn't load the leaderboard. Check your connection."; return; }
  $('boardList').replaceChildren(...rows.map((r, i) => {
    const li = document.createElement('li');
    if (r.me) li.className = 'me';
    li.append(text('span', 'r', String(i + 1)), text('span', 'n', r.name), text('span', 's', r.score.toLocaleString())); // names: text only
    return li;
  }));
  $('boardYou').textContent = !rows.length ? 'No one on this board yet. Be the first!' : me && !rows.some(r => r.me) ? `You: #${me.rank} of ${me.of} · ${me.score}` : account.user ? '' : 'Sign in (in Settings) to join the board.';
}
async function signIn() {
  const msg = document.querySelector('.acctMsg');
  msg.hidden = true;
  if (!(await account.signIn())) { msg.textContent = "Can't reach sign-in right now. Check your connection."; msg.hidden = false; }
}
function openName() {
  showScreen('nameScreen', true);
  $('acctNameInput').value = account.name ?? '';
  $('acctNameErr').textContent = '';
}
async function saveName() {
  const err = await account.rename($('acctNameInput').value);
  if (err) $('acctNameErr').textContent = err; else back();
}

// ---------- Input ----------
function pause() {
  if (!onTable() || !$('ui').hidden) return;
  if (app.mode === 'solo') app.T?.stop();
  $('pauseNote').textContent = app.mode === 'solo' ? '' : 'The game keeps going while this menu is open.';
  $('quitBtn').textContent = 'Leave table';
  $('quitBtn').dataset.armed = '';
  $('summary').hidden = true;
  showScreen('pause');
}
function resume() {
  showScreen(null);
  if (app.mode === 'solo' && app.T && !app.view?.over) app.T.resume();
  if (app.view) drawSummary(app.view);
}
$('ui').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.game) return openSetup(b.dataset.game);
  if (b.dataset.length) { app.length = b.dataset.length; store.set('lime-length', app.length); return openSetup(); }
  if (b.dataset.count) {
    const G = GAMES[app.game];
    app.counts[app.game] = Math.max(G.min, Math.min(G.max, soloCount() + Number(b.dataset.count)));
    store.set('lime-counts', app.counts);
    return openSetup();
  }
  if (b.dataset.board) return openBoard(b.dataset.board);
  if (b.dataset.drop != null) { app.seats.splice(+b.dataset.drop, 1); return seatsChanged(); }
  const a = b.dataset.action;
  if (a === 'play') openGames();
  else if (a === 'join') { showScreen('join', true); $('joinErr').textContent = ''; $('codeInput').focus({ preventScroll: true }); }
  else if (a === 'joinGo') joinGo();
  else if (a === 'solo') startSolo();
  else if (a === 'host') startHost();
  else if (a === 'rules') openRules();
  else if (a === 'settings') showScreen('settings', true);
  else if (a === 'board') openBoard();
  else if (a === 'back') back();
  else if (a === 'share') share();
  else if (a === 'addBot') { app.seats.push({ name: botName(app.seats), kind: 'bot' }); seatsChanged(); }
  else if (a === 'deal') deal();
  else if (a === 'leave') leaveTable();
  else if (a === 'resume') resume();
  else if (a === 'quit') { // a second tap to be sure
    if (app.mode === 'solo' || b.dataset.armed) leaveTable();
    else { b.dataset.armed = '1'; b.textContent = app.mode === 'host' ? 'Tap again: this ends the game for everyone' : 'Tap again to leave'; }
  } else if (a === 'again') { if (app.mode === 'host') deal(); else startSolo(); }
  else if (a === 'menu') { if (app.mode === 'host') backToRoom(); else leaveTable(); }
  else if (a === 'signin') signIn();
  else if (a === 'signout') account.signOut();
  else if (a === 'rename') openName();
  else if (a === 'saveName') saveName();
});
$('codeInput').addEventListener('input', e => { e.target.value = cleanCode(e.target.value); });
$('optRows').addEventListener('change', e => {
  const all = store.get('lime-opts', {});
  all[app.game] = { ...gameOpts(), [e.target.dataset.opt]: e.target.checked };
  store.set('lime-opts', all);
});
$('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinGo(); });
$('acctNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') saveName(); });
$('nameInput').addEventListener('change', e => {
  const n = e.target.value.trim().replace(/\s+/g, ' ').slice(0, 16);
  if (n) { localName = n; store.set('lime-name', n); }
  e.target.value = localName;
});
$('sound').addEventListener('change', e => { settings.sound = e.target.checked; store.set('lime-sound', settings.sound); });
$('fast').addEventListener('change', e => { settings.fast = e.target.checked; store.set('lime-fast', settings.fast); if (app.T) app.T.speed = speed(); });

$('table').addEventListener('click', e => {
  const v = app.view;
  if (!v || !$('ui').hidden) return;
  const card = e.target.closest('#hand .card'), btn = e.target.closest('#buttons button');
  if (e.target.closest('#pauseBtn')) return pause();
  if (e.target.closest('#sortBtn')) { app.sortRank = !app.sortRank; return render(v); }
  if (card) {
    const c = card.dataset.c, h = v.hand.find(x => x.c === c);
    if (v.handMode === 'play') {
      if (app.sel.has(c) && v.mine && h?.ok) { app.sel.clear(); store.set('lime-taught', true); return send({ t: 'play', c }); }
      if (v.mine && !h?.ok) { sfx.no(); card.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 160 }); return; }
      app.sel.clear();
      app.sel.add(c);
    } else if (v.handMode === 'pick') { if (app.sel.has(c)) app.sel.delete(c); else app.sel.add(c); }
    return render(v);
  }
  if (btn) {
    const b = v.buttons[+btn.dataset.bi];
    if (!b) return;
    const move = { ...b.move };
    if (b.pick != null) { const cs = handOrder(v).filter(c => app.sel.has(c)); move.cs = cs; move.c = cs[0]; app.sel.clear(); }
    return send(move);
  }
  const pile = e.target.closest('.pile[data-mi]');
  if (pile) return send(app.centerMoves[+pile.dataset.mi]);
  const meld = e.target.closest('.meld');
  if (meld && !meld.disabled) {
    if (app.sel.size !== 1) { $('status').textContent = 'Pick one card to lay off on that meld'; return; }
    const c = [...app.sel][0];
    app.sel.clear();
    return send({ t: 'layoff', c, m: +meld.dataset.meld });
  }
});
$('sumBtn').addEventListener('click', () => { $('sumBtn').hidden = true; send({ t: 'ready' }); });
$('bannerBtn').addEventListener('click', () => { if ($('bannerBtn').textContent === 'OK') banner(null); else leaveTable(); });
addEventListener('keydown', e => {
  if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && onTable() && e.target.tagName !== 'INPUT') {
    if ($('ui').hidden) pause(); else if (!$('pause').hidden) resume();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && app.mode === 'solo') pause(); });

// ---------- Start ----------
$('sound').checked = settings.sound;
$('fast').checked = settings.fast;
$('nameInput').value = localName;
updateMain();
showScreen('main');
{
  const code = cleanCode(new URLSearchParams(location.search).get('room') ?? '');
  if (code.length === 4) { showScreen('join', true); $('codeInput').value = code; }
}
window.lime = { app, send, render, GAMES }; // (for the playtest)
