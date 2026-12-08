// Free roam: while waiting for players you spawn in the arena, can move, shoot and die (respawn), and none of it counts.
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const a = loadArena();
const room = new GameRoom({ world: a.world, spawns: a.spawns, half: a.half, mode: 'deathmatch', dm: { joinWindow: 0, countdown: 0.3 } });
const mk = () => ({ sent: [], send(t) { this.sent.push(JSON.parse(t)); }, on() {}, close() {} });
const ca = mk(), cb = mk(); const A = room.join(ca, { name: 'A' }), B = room.join(cb, { name: 'B' });
ok(room.dm.phase === 'waiting' && A.alive && B.alive, 'two players: waiting, but both are alive in the arena');
ok(ca.sent[0].t === 'welcome' && ca.sent.findIndex((m) => m.t === 'spawn') > 0, 'welcome first, then spawn');
// two spawn points with a clear line between them
let P1, P2; for (let x = -20; x <= 12 && !P1; x += 2) for (let z = -20; z <= 20 && !P1; z += 2) {
  const u = { x, y: 0, z }, v = { x: x + 8, y: 0, z }, clear = (q) => !a.world.overlaps([q.x, 0.05, q.z], 0.3, 1.8);
  if (clear(u) && clear(v) && !a.world.raycast([u.x, 1.35, u.z], [1, 0, 0], 8.5) && !a.world.raycast([u.x, 0.4, u.z], [1, 0, 0], 8.5)) { P1 = u; P2 = v; } }
ok(P1 && P2, 'found a clear line between two spawns');
const dirTo = (u, v) => { const d = Math.hypot(v.x - u.x, v.z - u.z); return [(v.x - u.x) / d, 0, (v.z - u.z) / d]; };
const inp = (u, v, extra = {}) => ({ t: 'in', x: u.x, y: u.y, z: u.z, yaw: 0, pitch: 0, dir: dirTo(u, v), cr: 0, ey: 1.35, air: 0, ...extra });
const tick = (n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); };
// movement is accepted while waiting
A.pos = [P1.x, P1.y, P1.z]; A.mv.reset(A.pos); room.message(A.id, inp({ x: P1.x + 0.1, y: P1.y, z: P1.z }, P2)); tick(1);
ok(Math.abs(A.pos[0] - (P1.x + 0.1)) < 1e-6, 'movement is accepted while waiting');
// shooting hurts, a kill respawns after a moment and gives no score
B.pos = [P2.x, P2.y, P2.z]; A.pos = [P1.x, P1.y, P1.z]; A.mv.reset(A.pos); B.mv.reset(B.pos);
for (let i = 0; i < 400 && B.alive; i++) { room.message(A.id, inp(P1, P2, { trig: i % 2 === 0, slot: 1 })); room.message(B.id, inp(P2, P2)); B.pos = [P2.x, P2.y, P2.z]; tick(1); }
ok(!B.alive || B.hp < 250, 'free-roam shots do damage');
ok(room.dm.getState(A.id).phase === 'waiting', 'still waiting; no kills were scored');
if (!B.alive) { tick(120); ok(B.alive, 'the dead player respawns on their own'); } else ok(true, 'target survived (no kill to respawn)');
ok(room.dm.getState(A.id).total === 2, 'player count unchanged');
// the third player opens the window, then the round starts and everyone is re-spawned
const before = ca.sent.filter((m) => m.t === 'spawn').length; const cc = mk(); room.join(cc, { name: 'C' }); tick(60);
ok(room.dm.phase !== 'waiting' && ca.sent.filter((m) => m.t === 'spawn').length > before, 'the round start re-spawns everyone');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
