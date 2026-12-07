// End-to-end multiplayer test: real HTTP/WebSocket server, real Node WebSocket clients, real rules.
import { startGame } from '../server/index.js';
import { loadArena } from '../server/world.js';
import { buildArenaForCompare } from './_cmp.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const g = await startGame(0, { profileFile: null, dm: { joinWindow: 0, countdown: 0.3, roundTime: 30, endDelay: 0.6, minPlayers: 2 } });
const url = `ws://127.0.0.1:${g.port}/ws`;

class Client {
  constructor(name, loadout) {
    this.name = name; this.msgs = []; this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m); if (m.t === 'welcome') this.id = m.id; if (m.t === 'spawn') this.spawn = m; if (m.t === 'snap') this.snap = m; };
    this.loadout = loadout;
  }
  async join() { await this.ready; this.ws.send(JSON.stringify({ t: 'join', mode: 'deathmatch', name: this.name, loadout: this.loadout })); }
  send(o) { this.ws.send(JSON.stringify(o)); }
  of(t) { return this.msgs.filter((m) => m.t === t); }
  evs(type) { return this.of('ev').map((m) => m.e).filter((e) => e.type === type); }
  async until(fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(15); } return false; }
}

// ---- joining, waiting, countdown, spawns
const a = new Client('Alice', { primary: 'assault_rifle', secondary: 'pistol' }); await a.join();
ok(await a.until(() => a.id), 'welcome received');
ok(a.of('welcome')[0].state.phase === 'waiting', 'alone: waiting for players');
const b = new Client('<b>Bob\u0000</b>' + 'x'.repeat(40), { primary: 'sniper', secondary: 'hacker' }); await b.join();
ok(await b.until(() => b.id), 'second player joins');
ok(await a.until(() => a.evs('roundCountdown').length && a.evs('roundStart').length), 'round countdown then start');
ok(a.spawn && b.spawn && (a.spawn.x !== b.spawn.x || a.spawn.z !== b.spawn.z), 'players get different spawns');
ok(b.of('welcome')[0].name.length <= 16 && !/[\u0000]/.test(b.of('welcome')[0].name), 'name sanitised');
ok(b.spawn.loadout.primary === 'sniper' && b.spawn.loadout.secondary === 'pistol', 'invalid secondary replaced, valid primary kept');
ok(await a.until(() => a.snap && a.snap.players.length === 2), 'snapshots list both players');

// helper: put both players in a clear lane (using server-known spawn data, then walking is client-side -> use input)
const room = g.room;
const pa = room.players.get(a.id), pb = room.players.get(b.id);
function place(p, x, z) { p.pos = [x, 0.1, z]; p.budget = 6; }
// ---- speed check
const before = [...pa.pos];
a.send({ t: 'in', x: before[0] + 50, y: before[1], z: before[2], yaw: 0, pitch: 0, dir: [0, 0, -1] });
ok(await a.until(() => a.of('correct').length), 'teleport rejected and corrected');
ok(Math.abs(pa.pos[0] - before[0]) < 0.01, 'server position unchanged after a teleport attempt');

// ---- shooting: a looks down a clear lane at b
place(pa, 0, 16); place(pb, 0, 6);   // same lane the practice dummy uses (clear, no walls)
const aim = (from, to) => { const d = [to[0] - from[0], (to[1] + 1.0) - (from[1] + 1.65), to[2] - from[2]]; const l = Math.hypot(...d); return d.map((v) => v / l); };
let dir = aim(pa.pos, pb.pos);
a.send({ t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir, trig: false });
await sleep(100);
a.send({ t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir, trig: true, ads: true });
ok(await a.until(() => a.of('hit').length > 0, 2000), 'shooter receives a server hit confirmation');
ok(await b.until(() => b.of('hp').length > 0), 'victim receives hp update from the server');
ok(b.of('hp')[0].hp < 250 && pb.hp < 250, 'server applied damage');
ok(await b.until(() => b.of('shot').length > 0), 'other players are told about the shot (tracers)');
ok(a.of('shot').length === 0, 'shooter is not sent their own shot back');
// keep firing until dead
ok(await a.until(() => a.evs('elimination').length > 0 && a.evs('roundEnd').length > 0, 6000), 'kill ends the round (last survivor)');
const end = a.evs('roundEnd')[0];
ok(end.winnerId === a.id && end.reason === 'last_survivor', 'Alice wins the round');
const el = a.evs('elimination')[0];
ok(el.killerId === a.id && el.victimId === b.id && el.weapon === 'Assault Rifle', 'elimination event names killer, victim, weapon');
a.send({ t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir, trig: false });

// ---- wall blocks shots (server checks the arena geometry)
ok(await a.until(() => a.evs('roundCountdown').length >= 2 && a.evs('roundStart').length >= 2, 4000), 'next round starts automatically');
const hpBefore = pb.hp;
const arena = loadArena(); const box = arena.world.boxes.find((x) => x.max[1] - x.min[1] > 3 && x.max[0] - x.min[0] > 3);
const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2;
place(pa, cx, box.max[2] + 3); place(pb, cx, box.min[2] - 3);
dir = aim(pa.pos, pb.pos);
a.send({ t: 'in', x: pa.pos[0], y: 0.1, z: pa.pos[2], yaw: 0, pitch: 0, dir, trig: true });
await sleep(700);
a.send({ t: 'in', x: pa.pos[0], y: 0.1, z: pa.pos[2], yaw: 0, pitch: 0, dir, trig: false });
ok(pb.hp === hpBefore && pa.slots[1].mag < pa.slots[1].def.mag, 'bullets stop at walls but still cost ammo');

// ---- cheating: client cannot fire faster than the weapon, or without ammo
const w = pa.slots[1]; const mag0 = w.mag;
for (let i = 0; i < 20; i++) a.send({ t: 'in', x: pa.pos[0], y: 0.1, z: pa.pos[2], yaw: 0, pitch: 0, dir, trig: i % 2 === 0 });
await sleep(150);
ok(mag0 - w.mag <= 6, `fire rate is server-limited (${mag0 - w.mag} shots in 150 ms)`);
ok(await a.until(() => true) && a.of('hp').length === 0, 'shooters never get hp messages for their own bullets');

// ---- garbage input is ignored
a.ws.send('not json'); a.send({ t: 'in', x: 'NaN', y: null, z: {} }); a.send({ t: 'in', x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0 }); a.send({ t: 'nope' });
await sleep(100); ok(a.ws.readyState === 1 && Number.isFinite(pa.pos[0]), 'malformed messages are ignored');

// ---- disconnect mid-round
const c = new Client('Cara'); await c.join(); ok(await c.until(() => c.id), 'third player joins mid round');
b.ws.close(); ok(await a.until(() => a.of('left').length > 0), 'others are told when a player leaves');
ok(room.size === 2, 'room size updated');

// ---- static files still served + WS path guard
const html = await (await fetch(`http://127.0.0.1:${g.port}/`)).text();
ok(html.includes('SHADOWSTRIKE'), 'static pages still served');
const bad = new WebSocket(`ws://127.0.0.1:${g.port}/other`); const badRes = await new Promise((r) => { bad.onerror = () => r('error'); bad.onopen = () => r('open'); });
ok(badRes === 'error', 'wrong WebSocket path refused');

// ---- server geometry matches the client's arena
{ const live = await buildArenaForCompare(); let same = 0, n = 300;
  for (let i = 0; i < n; i++) { const o = [(Math.sin(i * 12.9898) * 43758.5453 % 1) * 100 - 50, 1.5, (Math.sin(i * 78.233) * 43758.5453 % 1) * 100 - 50]; const th = i * 0.7; const d = [Math.cos(th), 0, Math.sin(th)];
    const r1 = live.raycast(o, d, 80), r2 = arena.world.raycast(o, d, 80); if ((r1 == null) === (r2 == null) && (!r1 || Math.abs(r1.dist - r2.dist) < 1e-9)) same++; }
  ok(same === n, `server arena raycasts match the client arena (${same}/${n})`); }

a.ws.close(); c.ws.close(); g.stop();
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
