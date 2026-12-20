// Card Lime rooms. The host's browser runs the table (js/table.js); guests only show the views the host sends them and
// send back their moves. Card games send few messages, so it all goes over the Arcade's Supabase Realtime (no WebRTC):
// presence on the room's channel says who's there, and each guest has a channel of its own with the host. What goes
// over a guest's channel is encrypted with a key only that guest and the host share (ECDH, then AES-GCM), so nobody can
// read someone else's hand off the network. With ?net=local, a BroadcastChannel stands in for Supabase, so the
// headless test can run several players as pages in one browser.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: easy to read out
const newCode = () => Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(rand() * CODE_LETTERS.length)]).join('');
const cleanCode = text => String(text).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
const newId = () => Math.random().toString(36).slice(2, 10);
const localNet = typeof location !== 'undefined' && new URLSearchParams(location.search).get('net') === 'local';
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- Channels: broadcast + presence ----------
// { ready, on(event, fn), send(event, data), track(meta), people(), close() }. 'presence' fires when people change,
// 'up' each time the channel (re)connects.
let sb = null;
function realChannel(name, key) {
  sb ??= window.supabase.createClient(ARCADE_URL, ARCADE_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'lime-rooms' }, realtime: { params: { eventsPerSecond: 40 } } });
  const fns = {}, emit = (e, d) => (fns[e] ?? []).forEach(f => { try { f(d); } catch (err) { console.error(err); } });
  const ch = sb.channel(name, { config: { presence: { key }, broadcast: { self: false } } });
  let meta = null;
  ch.on('broadcast', { event: 'm' }, ({ payload }) => emit(payload.e, payload.d));
  ch.on('presence', { event: 'sync' }, () => emit('presence'));
  const ready = new Promise((res, rej) => ch.subscribe(status => {
    if (status === 'SUBSCRIBED') { if (meta) ch.track(meta).catch(() => {}); res(); emit('up'); } // (track again after a reconnect)
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rej(new Error("Can't reach the room server. Check your connection."));
  }));
  return {
    ready, on: (e, f) => (fns[e] ??= []).push(f),
    send: (e, d) => ch.send({ type: 'broadcast', event: 'm', payload: { e, d } }),
    track: m => { meta = m; return ch.track(m); },
    people: () => Object.entries(ch.presenceState()).map(([k, v]) => ({ key: k, ...v[0] })),
    close: () => sb.removeChannel(ch).catch(() => {}),
  };
}
function localChannel(name, key) {
  const bc = new BroadcastChannel(`lime-${name}`), fns = {}, seen = new Map();
  const emit = (e, d) => (fns[e] ?? []).forEach(f => { try { f(d); } catch (err) { console.error(err); } });
  let meta = null;
  bc.onmessage = ({ data }) => {
    if (data.p) { const had = seen.has(data.p); seen.set(data.p, { meta: data.meta, t: Date.now() }); if (!had) emit('presence'); }
    else if (data.gone) { if (seen.delete(data.gone)) emit('presence'); }
    else emit(data.e, data.d);
  };
  const beat = setInterval(() => {
    if (meta) bc.postMessage({ p: key, meta });
    let changed = false;
    for (const [k, v] of seen) if (Date.now() - v.t > 4000) { seen.delete(k); changed = true; }
    if (changed) emit('presence');
  }, 1000);
  return {
    ready: Promise.resolve(), on: (e, f) => (fns[e] ??= []).push(f),
    send: (e, d) => bc.postMessage({ e, d }),
    track: m => { meta = m; bc.postMessage({ p: key, meta }); return Promise.resolve(); },
    people: () => [...seen].map(([k, v]) => ({ key: k, ...v.meta })).concat(meta ? [{ key, ...meta }] : []),
    close: () => { if (meta) bc.postMessage({ gone: key }); clearInterval(beat); bc.close(); return Promise.resolve(); },
  };
}
const openChannel = (name, key) => (localNet ? localChannel : realChannel)(name, key);

// ---------- Encryption ----------
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyPair() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  return { kp, pub: await crypto.subtle.exportKey('jwk', kp.publicKey) };
}
async function sharedKey(kp, pubJwk) {
  const pub = await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)))) };
}
const unseal = async (key, box) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct))));

// ---------- The host ----------
// ev: join(id, name) -> null to let them in, or a message saying why not; sync(id) (send them the lobby and their
// view); move(id, move); gone(id) (left or lost); back(id). Returns { code, view(id, v), lobby(data), close() }.
async function hostRoom(code, me, name, ev) {
  const { kp, pub } = await keyPair();
  const main = openChannel(`lime-${code}`, me), guests = new Map(); // id -> { key, ch, n, away }
  main.on('hello', async d => {
    if (!d?.id || !d.pub) return;
    const pubStr = JSON.stringify(d.pub), old = guests.get(d.id);
    if (old?.pubStr === pubStr) return old.ch.ready.then(() => main.send('welcome', { to: d.id, pub })); // a repeated hello
    const why = ev.join(d.id, String(d.name ?? 'Player').slice(0, 20));
    if (why) return main.send('nope', { to: d.id, why });
    const g = { pubStr, n: 0 };
    guests.set(d.id, g);
    await old?.ch.close(); // (back after a reload, with a new key)
    const key = await sharedKey(kp, d.pub), ch = openChannel(`lime-${code}-${d.id}`, me);
    Object.assign(g, { key, ch });
    ch.on('m', async box => {
      let msg;
      try { msg = await unseal(key, box); } catch { return; }
      if (guests.get(d.id) !== g) return;
      if (msg.sync) { if (g.away) { g.away = false; ev.back(d.id); } ev.sync(d.id); }
      if (msg.move) ev.move(d.id, msg.move);
    });
    await ch.ready;
    main.send('welcome', { to: d.id, pub });
  });
  main.on('bye', d => { if (guests.has(d?.id)) { guests.get(d.id).ch?.close(); guests.delete(d.id); ev.gone(d.id, true); } });
  // Someone missing from presence for 5 s has dropped out; when they reappear, they're back.
  main.on('presence', () => setTimeout(() => {
    const here = new Set(main.people().map(p => p.key));
    for (const [id, g] of guests) {
      if (!g.ch) continue;
      if (!here.has(id) && !g.away) { g.away = true; ev.gone(id, false); }
      else if (here.has(id) && g.away) { g.away = false; ev.back(id); }
    }
  }, 5000));
  await main.ready;
  await main.track({ host: true, name });
  return {
    code,
    async view(id, v) { const g = guests.get(id); if (g?.ch) g.ch.send('m', await seal(g.key, { v, n: ++g.n })); },
    lobby: data => main.send('lobby', data),
    close() { main.send('closed', {}); for (const g of guests.values()) g.ch?.close(); main.close(); },
  };
}

// ---------- A guest ----------
// ev: lobby(data), view(v), host(here: bool), closed(reason). Resolves to { move(m), leave() } once the host lets
// us in, or rejects with a message for the player.
async function joinRoom(code, me, name, ev) {
  const { kp, pub } = await keyPair();
  const main = openChannel(`lime-${code}`, me);
  await main.ready;
  await main.track({ name });
  let host = null;
  for (let k = 0; k < 24 && !host; k++) { await wait(250); host = main.people().find(p => p.host); }
  if (!host) { main.close(); throw new Error('Room not found. Check the code.'); }
  let key = null, ch = null, seq = 0, hostHere = true, closed = false, welcomed = false;
  const sync = async () => { if (ch && key) ch.send('m', await seal(key, { sync: true })); };
  const room = {
    async move(m) { if (ch && key) ch.send('m', await seal(key, { move: m })); },
    leave() { if (closed) return; closed = true; main.send('bye', { id: me }); ch?.close(); main.close(); },
  };
  main.on('lobby', d => ev.lobby(d));
  main.on('closed', () => { if (!closed) { room.leave(); ev.closed('The host closed the room.'); } });
  main.on('presence', () => {
    const here = main.people().some(p => p.key === host.key);
    if (here !== hostHere) { hostHere = here; ev.host(here); if (here) sync(); }
  });
  return new Promise((resolve, reject) => {
    let done = false;
    main.on('nope', d => { if (d.to === me && !done) { done = true; main.close(); reject(new Error(d.why)); } });
    main.on('welcome', async d => {
      if (d.to !== me || welcomed) return;
      welcomed = true;
      key = await sharedKey(kp, d.pub);
      ch = openChannel(`lime-${code}-${me}`, me);
      ch.on('m', async box => {
        try { const msg = await unseal(key, box); if (msg.v && msg.n > seq) { seq = msg.n; ev.view(msg.v); } } catch {}
      });
      ch.on('up', sync); // (after a reconnect too)
      await ch.ready;
      await sync();
      done = true;
      resolve(room);
    });
    (async () => { // say hello until the host answers (it may have missed the first one)
      for (let k = 0; k < 6 && !welcomed && !done; k++) { main.send('hello', { id: me, name, pub }); await wait(2000); }
      if (!welcomed && !done) { done = true; main.close(); reject(new Error("The room didn't answer. Try again.")); }
    })();
  });
}
