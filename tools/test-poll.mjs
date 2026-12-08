// The HTTPS fallback (for networks that block WebSockets): raw protocol, then the real client Net class with WebSocket disabled.
import { startGame } from '../server/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const g = await startGame(0, { profileFile: null, dm: { joinWindow: 0, minPlayers: 2, countdown: 0.2 } });
const base = `http://127.0.0.1:${g.port}`;
// ---- raw protocol
{ const o = await (await fetch(`${base}/rt/open`, { method: 'POST' })).json(); ok(o.c && typeof o.c === 'string', 'open gives a connection id');
  const post = (p, body) => fetch(`${base}/rt/${p}?c=${o.c}`, { method: 'POST', body: body && JSON.stringify(body) });
  const poll = async () => JSON.parse('[' + (await (await fetch(`${base}/rt/poll?c=${o.c}`)).json()).join(',') + ']');
  const r1 = await post('send', [{ t: 'join', mode: 'deathmatch', name: 'Raw' }]); ok(r1.status === 204, 'send is accepted');
  const first = await poll(); ok(first.some((m) => m.t === 'welcome'), 'poll delivers the welcome message');
  const t0 = Date.now(); const empty = fetch(`${base}/rt/poll?c=${o.c}`); await sleep(100); await post('send', [{ t: 'in', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, dir: [0, 0, -1], trig: false }]); const second = await (await empty).json(); ok(Date.now() - t0 < 3000, 'a waiting poll is answered as soon as there is data');
  ok(g.rooms.deathmatch.size === 1, 'the server sees one player'); 
  ok((await fetch(`${base}/rt/poll?c=nope`)).status === 410, 'unknown connection: 410');
  ok((await fetch(`${base}/rt/send?c=${o.c}`, { method: 'POST', body: 'not json' })).status === 400, 'bad body: 400');
  await post('close'); await sleep(100); ok(g.rooms.deathmatch.size === 0, 'closing removes the player'); }
// ---- real client Net with WebSockets blocked
globalThis.location = { protocol: 'http:', host: `127.0.0.1:${g.port}` };
const RealWS = globalThis.WebSocket; globalThis.WebSocket = class { constructor() { setTimeout(() => this.onerror?.(), 5); } close() {} };   // a network that kills WebSockets
const { Net } = await import('../public/js/net/Net.js');
{ Net.pollOnly = false; const a = new Net(), b = new Net(); const got = { a: [], b: [] }; a.on('snap', (m) => got.a.push(m)); b.on('snap', (m) => got.b.push(m));
  const wa = await a.connect({ mode: 'deathmatch', name: 'A' }); ok(a.transport === 'http' && wa.id, 'WebSocket blocked: the client falls back to HTTP and still gets its welcome');
  const wb = await b.connect({ mode: 'deathmatch', name: 'B' }); ok(Net.pollOnly && wb.id !== wa.id, 'second player connects too (straight over HTTP)');
  await sleep(1200);
  ok(g.rooms.deathmatch.size === 2 && g.rooms.deathmatch.dm.phase !== 'waiting', 'two players over HTTP start a match');
  ok(got.a.length >= 5 && got.b.length >= 5, `snapshots keep arriving over HTTP (${got.a.length}, ${got.b.length})`);
  const n0 = got.a.length; for (let i = 0; i < 10; i++) { a.send({ t: 'in', x: 0, y: 0.1, z: 0, yaw: 0, pitch: 0, dir: [0, 0, -1], trig: false }); await sleep(20); }
  await sleep(300); ok(got.a.length > n0, 'and it keeps going while sending inputs');
  let closed = false; a.handlers.close = () => { closed = true; }; g.rooms.deathmatch.leave(wa.id);
  a.close(); b.close(); await sleep(200); ok(g.rooms.deathmatch.size === 0, 'closing the clients empties the room'); }
globalThis.WebSocket = RealWS; Net.pollOnly = false;
// ---- normal WebSocket still preferred when it works
{ const n = new Net(`ws://127.0.0.1:${g.port}/ws`); const w = await n.connect({ mode: 'deathmatch', name: 'WS' }); ok(n.transport === 'websocket' && !Net.pollOnly && w.id, 'when WebSockets work they are used'); n.close(); }
await sleep(150); g.stop();
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
