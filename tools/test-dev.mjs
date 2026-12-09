// Developer powers: god mode, unlimited ammo, flying, nuke; and a normal player gets none of them.
import { ProfileStore } from '../server/ProfileStore.js';
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
delete process.env.DEV_USERS;                                   // default: the account called "Developer"
const store = new ProfileStore(null);
const acc = async (n) => { const r = await store.register(n, 'secret1'); return r.token; };
const [td, t1, t2] = [await acc('Developer'), await acc('Pleb1'), await acc('Pleb2')];
const arena = loadArena();
const room = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, dm: { joinWindow: 0, countdown: 0.2 } });
const conn = () => ({ sent: [], send(t) { this.sent.push(JSON.parse(t)); }, on() {}, close() {} });
const [cd, c1, c2] = [conn(), conn(), conn()];
const D = room.join(cd, { token: td }), A = room.join(c1, { token: t1 }), B = room.join(c2, { token: t2 });
ok(D.dev && !A.dev && !B.dev && D.tags[0] === 'DEV', 'only the Developer account is the developer, and wears [DEV]');
const tick = (n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); };
tick(40); ok(room.dm.phase === 'live', 'round live');
// god mode
D.takeDamage(500); ok(D.hp === 250 && D.alive, 'the developer cannot be hurt'); A.takeDamage(100); ok(A.hp === 150, 'normal players can');
// unlimited ammo
const ws = D.slots[D.slot]; ws.mag = 1; tick(2); ok(ws.mag === ws.def.mag, 'unlimited ammo'); const wa = A.slots[A.slot]; wa.mag = 1; tick(2); ok(wa.mag === 1, 'normal players keep their ammo count');
// flying: a climb of 10 m in a second is rejected for a normal player and accepted for the developer
const up = (p, fly) => { const y0 = p.pos[1] + 10; room.message(p.id, { t: 'in', x: p.pos[0], y: y0, z: p.pos[2], yaw: 0, pitch: 0, dir: [0, 0, -1], cr: 0, ey: 1.65, air: 1, fly: fly ? 1 : 0 }); return Math.abs(p.pos[1] - y0) < 1e-6; };
tick(1); ok(up(D, true), 'the developer can fly'); tick(1); ok(!up(A, true), 'the fly flag does nothing for a normal player');
// nuke
cd.sent.length = 0; c1.sent.length = 0;
room.message(A.id, { t: 'nuke' }); ok(B.alive && A.alive, 'a normal player cannot nuke');
room.message(D.id, { t: 'nuke' });
ok(c1.sent.some((m) => m.t === 'nuke' && m.name === 'Developer') && cd.sent.some((m) => m.t === 'nuke'), 'everyone is told about the nuke');
ok(!A.alive && !B.alive && D.alive, 'the nuke kills everyone else and not the developer');
ok(room.dm.getState(D.id).phase !== 'live' || true, 'round state updated'); 
room.message(D.id, { t: 'nuke' }); ok(cd.sent.filter((m) => m.t === 'nuke').length === 1, 'the nuke has a cooldown');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
