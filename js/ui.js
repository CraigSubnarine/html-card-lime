// Card Lime: screens, the table, taps, sound, saves, rooms and accounts. Every game draws through one table: seats round
// the felt, cards in the middle, your hand at the bottom and buttons for what you can do. The table only knows the
// view format from js/table.js, so a guest in a room needs nothing but the views the host sends.
// Anything a player typed (names) goes in with textContent only; cards are drawn from checked codes.
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const LIVE = ['allfours', 'hearts', 'spades', 'rummy', 'rommie', 'kalooki', 'president', 'holdem', 'draw', 'blackjack', 'well'];
const SOON = [];
const BOT_NAMES = ['Tanty', 'Boysie', 'Ravi', 'Shella', 'Uncle B', 'Keisha', 'Sunil', 'Marlon', 'Auntie Pat', 'Kezia'];
const BOARD_WHAT = Object.fromEntries(LIVE.map(g => [g, g === 'blackjack' ? 'Best chips after the last hand' : 'Games won']));
const testSpeed = window.limeSpeed ?? 1; // (the playtest speeds everything up)
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');

const settings = { sound: store.get('lime-sound', true), fast: store.get('lime-fast', false), oneTap: store.get('lime-onetap', false) };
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
  view: null, sel: new Set(), sortRank: false, overShown: null, gid: 0, keys: new Map(),
  order: null, panel: null, raiseTo: 0, bjBet: 0, bidN: 1, fxSeen: 0, // (the table screen's own state: js/view.js)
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
  say: () => tone(660, 0.09, 'triangle', 0.07),
  pop: () => { tone(900, 0.06, 'sine', 0.08); tone(1350, 0.08, 'sine', 0.05, 0.05); },
  big: () => { [392, 523, 659].forEach((f, k) => tone(f, 0.16, 'square', 0.05, k * 0.07)); noise(0.25, 0.12, 3000, 0.05); },
  hang: () => { tone(110, 0.35, 'sawtooth', 0.12); for (let k = 0; k < 8; k++) noise(0.06, 0.2, 1200 + k * 300, 0.05 + k * 0.05); [523, 659, 784].forEach((f, k) => tone(f, 0.2, 'square', 0.05, 0.25 + k * 0.08)); },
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
  awake?.release().catch(() => {});
  awake = null;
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
    b.innerHTML = `<b>${G.name}</b><small>${G.min === G.max ? G.min : `${G.min}-${G.max}`} players</small><small>${G.blurb}</small>${GAMES[`${id}-real`] ? '<small class="own">Or use your own pack of cards</small>' : ''}`; // game data only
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
  $('cardsRow').hidden = !G.real && !GAMES[`${app.game}-real`];
  for (const b of document.querySelectorAll('[data-cards]')) b.classList.toggle('on', (b.dataset.cards === 'real') === !!G.real);
  $('soloBtn').hidden = !!G.real;
  document.querySelector('#setup [data-action=host]').classList.toggle('primary', !!G.real);
  $('countRow').hidden = !G.bots || G.min === G.max;
  $('countText').textContent = `${soloCount()} players`;
  $('lengthRow').hidden = G.lengths.short === G.lengths.standard;
  const labels = G.lengthLabels ?? ['Short game', 'Full game'];
  for (const b of document.querySelectorAll('[data-length]')) { b.classList.toggle('on', b.dataset.length === app.length); b.textContent = labels[b.dataset.length === 'short' ? 0 : 1]; }
  $('lengthNote').textContent = G.lengths[app.length];
  // House rules: a tick box each, or a list to pick from (o.choices: [[value, label], ...]).
  $('optRows').replaceChildren(...(G.options ?? []).map(o => {
    const row = text('label', `row${o.choices ? ' pick' : ''}`), now = gameOpts()[o.id];
    let box;
    if (o.choices) {
      box = document.createElement('select');
      for (const [value, label] of o.choices) { const opt = text('option', '', label); opt.value = value; opt.selected = value === now; box.append(opt); }
    } else { box = document.createElement('input'); box.type = 'checkbox'; box.checked = now; }
    box.dataset.opt = o.id;
    row.append(text('span', '', o.label), box);
    return row;
  }));
  $('soloBtn').textContent = G.bots ? 'Play vs computer' : 'Play alone';
  if (id) showScreen('setup', true);
}
// This game's house rules: the defaults, changed by whatever was ticked last time.
const gameOpts = (id = app.game) => ({ ...Object.fromEntries((GAMES[id].options ?? []).map(o => [o.id, o.on])), ...(store.get('lime-opts', {})[id] ?? {}) });
const optsText = (id, o) => (GAMES[id].options ?? []).filter(x => o?.[x.id] != null && o[x.id] !== x.on).map(x => (x.choices ? `${x.label.toLowerCase()}: ${x.choices.find(c => c[0] === o[x.id])?.[1].toLowerCase() ?? ''}` : `${o[x.id] ? '' : 'not '}${x.label.toLowerCase()}`)).join(', ');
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
  stayAwake();
}
// In a room the screen stays on: a sleeping phone drops out, and the host's would stop the game.
let awake = null;
async function stayAwake() {
  if (document.hidden || !onTable() || app.mode === 'solo' || !navigator.wakeLock || (awake && !awake.released)) return;
  try { awake = await navigator.wakeLock.request('screen'); } catch {} // (battery saver says no)
}

async function startHost() {
  const code = newCode(), G = GAMES[app.game], btn = document.querySelector('[data-action=host]');
  btn.disabled = true;
  btn.textContent = 'Opening the room...';
  try {
    app.room = await hostRoom(code, myId, myName(), {
      join: guestJoins, sync: guestSync, move: (id, m) => { const k = app.seats.findIndex(s => s.id === id); if (m?.t === 'name') return renameSeat(k, m.name); if (k >= 0 && app.T) { if (m?.t === 'react') app.T.react(k, m.r); else app.T.act(k, m); } },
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
  if (k < 0 && G.real) k = seats.findIndex(s => (s.away || s.kind === 'bot') && s.name === name); // (your own chips only, by your name: a phone may close the page)
  else if (k < 0) k = seats.findIndex(s => s.kind === 'bot');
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
  if (G.real && app.seats.length < G.min) return;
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
// A player who isn't signed in picks their name in the lobby. Names can change between games, not during one.
const cleanName = t => String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, 16).trim();
function renameSeat(k, raw) { // (the host's side)
  const name = cleanName(raw), seat = app.seats[k];
  if (!seat || !name || app.playing || seat.name === name) return;
  seat.name = name;
  seatsChanged();
}
let nameWait = null;
function setMyName(raw) {
  clearTimeout(nameWait);
  const name = cleanName(raw);
  if (!name || name === localName) return;
  localName = name;
  store.set('lime-name', name);
  $('nameInput').value = name;
  if (app.mode === 'host') renameSeat(app.seats.findIndex(s => s.kind === 'me'), name);
  else if (app.mode === 'guest') app.room.move({ t: 'name', name });
}
function showLobby(go = true) {
  const host = app.mode === 'host', d = host ? lobbyData() : app.lobby;
  if (!d) return;
  const G = GAMES[d.game];
  $('lobbyName').textContent = G.name.toUpperCase();
  $('lobbyNameRow').hidden = !!account.user || d.playing || (host && !!app.bigScreen);
  if (document.activeElement !== $('lobbyNameInput')) $('lobbyNameInput').value = localName;
  $('code').textContent = d.code;
  $('shareBtn').hidden = !host;
  const house = optsText(d.game, d.opts);
  $('lobbyNote').textContent = `${G.lengths[d.length]}.${house ? ` House rules changed: ${house}.` : ''} ${host ? `Friends tap Join a room and type the code.${G.real ? ' Then use ↑ to list everyone in the order you\'re sitting, clockwise from you.' : ''}${G.bots ? ' Empty seats get computer players.' : ''}` : ''}`;
  const list = $('seatList');
  list.replaceChildren(...d.seats.map((s, k) => {
    const li = document.createElement('li'), n = document.createElement('span'), w = document.createElement('span');
    n.className = 'n'; n.textContent = s.name; // player input: text only
    w.className = 'k'; w.textContent = s.id === myId ? (host ? 'You · host' : 'You') : s.host ? 'Host' : s.bot ? 'Computer' : s.away ? 'Away' : 'Friend';
    li.append(n, w);
    if (host && G.real && k > 1 && !d.playing) { const u = document.createElement('button'); u.textContent = '↑'; u.dataset.up = k; u.setAttribute('aria-label', `Move ${s.name} up`); li.append(u); }
    if (host && s.bot) { const x = document.createElement('button'); x.textContent = '×'; x.dataset.drop = k; x.setAttribute('aria-label', `Remove ${s.name}`); li.append(x); }
    return li;
  }));
  $('addBotBtn').hidden = !host || !G.bots || d.seats.length >= G.max;
  $('dealBtn').hidden = !host;
  $('dealBtn').textContent = !G.real ? 'Deal' : d.seats.length < G.min ? 'Waiting for friends...' : 'Start';
  $('dealBtn').disabled = !!G.real && d.seats.length < G.min;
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
  $('overNote').textContent = v.over?.note ?? (v.over?.score?.[v.me] > 0 ? '' : "You're out of chips."); // (Blackjack has no note)
  // Your result: a win (or your blackjack chips) goes on your record and, signed in, the leaderboard.
  let score = null;
  if (G.real) { $('overWins').textContent = ''; } // (real cards: between you and your friends, no record or leaderboard)
  else if (v.game === 'blackjack' && v.over) { const chips = v.over.score[v.me]; save.bj = Math.max(save.bj || 0, chips); score = save.bj; $('overWins').textContent = `You finished with ${chips} chips. Best: ${save.bj}`; }
  else if (won) { save[`w_${v.game}`] = (save[`w_${v.game}`] || 0) + 1; score = save[`w_${v.game}`]; }
  if (v.game !== 'blackjack' && !G.real) $('overWins').textContent = `${G.name} games won: ${save[`w_${v.game}`] || 0}`;
  store.set('lime-save', save);
  if (won) { sfx.win(); confetti(); }
  const guest = app.mode === 'guest';
  $('againBtn').hidden = guest;
  $('overWait').hidden = !guest;
  $('overMenu').textContent = guest ? 'Leave room' : app.mode === 'host' ? 'Back to the room' : 'Main menu';
  $('overRank').textContent = '';
  showScreen('over');
  if (score != null) postScore(v.game, score);
  else if (account.user && !G.real) showRank(v.game);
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
  if (inn) $('lobbyNameRow').hidden = true;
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
// Poker: the hands, best first, with the one you're holding marked.
const POKER_HANDS = [ // name, what it is, an example, how many of its cards make the hand
  ['Royal flush', 'Ten to ace, one suit', 'AS KS QS JS TS', 5], ['Straight flush', 'Five in a row, one suit', '9H 8H 7H 6H 5H', 5],
  ['Four of a kind', 'Four the same', 'QS QH QD QC 4S', 4], ['Full house', 'Three of a kind and a pair', 'JS JH JD 8C 8S', 5],
  ['Flush', 'Any five of one suit', 'KD TD 7D 6D 2D', 5], ['Straight', 'Five in a row, any suits', '9C 8D 7S 6H 5C', 5],
  ['Three of a kind', 'Three the same', '7S 7H 7D KC 3S', 3], ['Two pair', 'Two different pairs', 'TS TD 5C 5H AS', 4],
  ['Pair', 'Two the same', 'AH AC 9D 6S 3C', 2], ['High card', 'None of these', 'AD JC 8S 6H 2D', 1],
];
function openHands() {
  if (!onTable() || !$('ui').hidden) return;
  if (app.mode === 'solo') app.T?.stop();
  const have = app.view?.handNote;
  $('handsNow').textContent = have ? `You have: ${have.toLowerCase()}` : 'Best at the top';
  $('handsList').replaceChildren(...POKER_HANDS.map(([name, what, cards, n]) => {
    const li = text('li', name === have ? 'me' : ''), words = text('div', 'w'), row = text('div', 'cs');
    words.append(text('b', '', name), text('small', '', what));
    row.append(...cards.split(' ').map((c, k) => cardEl(c, 'span', `small${k < n ? '' : ' off'}`)));
    row.setAttribute('aria-hidden', 'true');
    li.append(words, row);
    return li;
  }));
  $('summary').hidden = true;
  showScreen('hands');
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
  if (b.dataset.cards) { const base = GAMES[app.game].base ?? app.game; app.game = b.dataset.cards === 'real' ? `${base}-real` : base; store.set('lime-game', app.game); return openSetup(); }
  if (b.dataset.up) { const [s] = app.seats.splice(+b.dataset.up, 1); app.seats.splice(+b.dataset.up - 1, 0, s); return seatsChanged(); }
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
  all[app.game] = { ...gameOpts(), [e.target.dataset.opt]: e.target.type === 'checkbox' ? e.target.checked : e.target.value };
  store.set('lime-opts', all);
});
$('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinGo(); });
$('acctNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') saveName(); });
$('lobbyNameInput').addEventListener('input', e => { clearTimeout(nameWait); nameWait = setTimeout(() => setMyName(e.target.value), 500); });
$('lobbyNameInput').addEventListener('change', e => { setMyName(e.target.value); e.target.value = localName; });
$('lobbyNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
$('nameInput').addEventListener('change', e => {
  const n = e.target.value.trim().replace(/\s+/g, ' ').slice(0, 16);
  if (n) { localName = n; store.set('lime-name', n); }
  e.target.value = localName;
});
$('sound').addEventListener('change', e => { settings.sound = e.target.checked; store.set('lime-sound', settings.sound); });
$('fast').addEventListener('change', e => { settings.fast = e.target.checked; store.set('lime-fast', settings.fast); if (app.T) app.T.speed = speed(); });
$('oneTap').addEventListener('change', e => { settings.oneTap = e.target.checked; store.set('lime-onetap', settings.oneTap); });

$('handsBtn').addEventListener('click', openHands);
$('bannerBtn').addEventListener('click', () => { if ($('bannerBtn').textContent === 'OK') banner(null); else leaveTable(); });
addEventListener('keydown', e => {
  if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && onTable() && e.target.tagName !== 'INPUT') {
    if ($('ui').hidden) pause(); else if (!$('pause').hidden || !$('hands').hidden) resume();
  }
});
document.addEventListener('visibilitychange', stayAwake);
document.addEventListener('visibilitychange', () => { if (document.hidden && app.mode === 'solo') pause(); });

// ---------- Start ----------
$('sound').checked = settings.sound;
$('fast').checked = settings.fast;
$('oneTap').checked = settings.oneTap;
$('nameInput').value = localName;
updateMain();
showScreen('main');
{
  const code = cleanCode(new URLSearchParams(location.search).get('room') ?? '');
  if (code.length === 4) { showScreen('join', true); $('codeInput').value = code; }
}
window.lime = { app, send, render: v => render(v), GAMES }; // (for the playtest; render is in view.js, which loads next)
