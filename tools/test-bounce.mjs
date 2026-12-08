// Ricochet: bullets that bounce off walls / the floor, vanish after 4 bounces or 6 s, hit players, can't hit the owner before a bounce.
import { GrenadeSystem } from '../shared/projectiles.js';
import { CollisionWorld } from '../public/js/world/Collision.js';
import { getWeapon, validForSlot, DEFAULT_LOADOUT, WEAPON_LIST } from '../shared/weapons.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const def = getWeapon('ricochet'), B = { ...def.bounce, damage: def.damage, headMult: def.headMult };
const mk = (targets = [], world = new CollisionWorld(), log = []) => ({ log, sys: new GrenadeSystem({ world, getTargets: () => targets, hooks: { damage: (id, a, o, k) => log.push([id, a, o, k]) } }) });
const run = (sys, sec) => { for (let t = 0; t < sec; t += 1 / 30) sys.update(1 / 30); };
const T = (id, x, z) => ({ id, pos: [x, 0, z], alive: true });

ok(validForSlot('secondary', 'ricochet') && validForSlot('primary', 'grappling_hook') && !validForSlot('primary', 'lmg') && !validForSlot('utility1', 'grappling_hook'), 'Ricochet is a secondary, the grappling hook a primary, the LMG is gone');
ok(!WEAPON_LIST.some((w) => w.id === 'lmg') && DEFAULT_LOADOUT.utility1 === 'knife', 'no LMG; the default utility is the knife');
{ const w = new CollisionWorld(); w.addBox([-5, 0, -9], [5, 6, -8], 'wall'); const { sys } = mk([], w);
  sys.shoot('a', [0, 1.5, 0], [0, 0, -1], B); run(sys, 0.1);
  const b = sys.bullets[0]; ok(b && b.vel[2] < -8, 'the bullet flies at ~10 m/s');
  run(sys, 1.5); ok(sys.bullets.length === 1 && sys.bullets[0].vel[2] > 8 && sys.bullets[0].bounces >= 1, 'it bounces straight back off a wall'); }
// bounces never run out: between two parallel walls it keeps bouncing until its lifetime ends
{ const w = new CollisionWorld(); w.addBox([-5, 0, -9], [5, 6, -8], 'wall'); w.addBox([-5, 0, 8], [5, 6, 9], 'wall'); const { sys } = mk([], w);
  sys.shoot('a', [0, 1.5, 0], [0, 0, -1], B);
  let max = 0; for (let t = 0; t < 14; t += 1 / 60) { sys.update(1 / 60); if (sys.bullets[0]) max = Math.max(max, sys.bullets[0].bounces); }
  ok(max > 8, `it keeps bouncing (${max} bounces so far)`); ok(sys.bullets.length === 1, 'and is still flying'); for (let t = 0; t < 12; t += 1 / 60) sys.update(1 / 60); ok(sys.bullets.length === 0, 'it despawns when its lifetime is over'); }
// never leaves the arena: with the outer bounds it reflects off the edge and the ceiling
{ const w = new CollisionWorld(); w.bounds = { half: 27, ceil: 28 }; const { sys } = mk([], w);
  sys.shoot('a', [0, 20, 0], [0.6, 0.5, 0.6], { ...B, life: 20 }); let out = false;
  for (let t = 0; t < 19; t += 1 / 60) { sys.update(1 / 60); const b = sys.bullets[0]; if (b && (Math.abs(b.pos[0]) > 27.01 || Math.abs(b.pos[2]) > 27.01 || b.pos[1] > 28.01 || b.pos[1] < -0.01)) out = true; }
  ok(!out && sys.bullets.length === 1, 'a bullet in open space stays inside the arena until its life ends'); }
// life limit in open space
{ const { sys } = mk(); sys.shoot('a', [0, 1.5, 0], [0, 0.02, -1], B); run(sys, 10); ok(sys.bullets.length <= 1, 'sanity'); run(sys, 16); ok(sys.bullets.length === 0, 'despawns after its time or by leaving the map'); }
// floor bounce
{ const { sys } = mk(); sys.shoot('a', [0, 1.5, 0], [0, -0.5, -1], B); run(sys, 0.5); ok(sys.bullets[0] && sys.bullets[0].vel[1] > 0 && sys.bullets[0].pos[1] >= 0, 'it bounces off the floor'); }
// players: damage, headshot, owner immunity until a bounce
{ const t = T('t', 0, -10), { sys, log } = mk([t]); sys.shoot('a', [0, 1.0, 0], [0, 0, -1], B); run(sys, 1.5);
  ok(log.length === 1 && log[0][0] === 't' && log[0][1] === 24 && log[0][3] === 'bounce' && sys.bullets.length === 0, 'a body hit does 24 and removes the bullet'); }
{ const t = T('t', 0, -10), { sys, log } = mk([t]); sys.shoot('a', [0, 1.6, 0], [0, 0, -1], B); run(sys, 1.5); ok(log[0] && log[0][1] === 36, `a headshot does x1.5 (${log[0]?.[1]})`); }
{ const me = T('a', 0, -3), w = new CollisionWorld(); w.addBox([-5, 0, -9], [5, 6, -8], 'wall'); const { sys, log } = mk([me], w);
  sys.shoot('a', [0, 1.0, 0], [0, 0, -1], B); run(sys, 0.15); ok(log.length === 0, 'it cannot hit its owner before bouncing');
  run(sys, 3); ok(log.some((l) => l[0] === 'a'), 'after bouncing it can hit the owner'); }
{ const wall = new CollisionWorld(); wall.addBox([-5, 0, -6], [5, 6, -5], 'wall'); const t = T('t', 0, -10), { sys, log } = mk([t], wall);
  sys.shoot('a', [0, 1.0, 0], [0, 0, -1], B); run(sys, 0.5); ok(log.length === 0, 'walls protect players behind them'); }
{ const { sys } = mk(); sys.shoot('a', [0, 1.5, 0], [0, 0, -1], B); const l = sys.list(); ok(l.length === 1 && l[0].k === 'bullet' && l[0].vz < 0, 'snapshot list carries the bullet and its velocity'); sys.clear(); ok(sys.bullets.length === 0, 'clear removes bullets'); }
// ---- online: the server fires it, damages the target, tells everyone
{ const { GameRoom } = await import('../server/GameRoom.js'); const { loadArena } = await import('../server/world.js'); const arena = loadArena();
  const room = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, rng: () => 0.5, dm: { minPlayers: 2, countdown: 0.1 } });
  const mkC = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); } }), ca = mkC(), cb = mkC();
  const A = room.join(ca, { name: 'A', loadout: { primary: 'assault_rifle', secondary: 'ricochet' } }), Bp = room.join(cb, { name: 'B', loadout: {} });
  const tick = (n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); }; tick(20);
  A.pos = [0, 0.1, 16]; Bp.pos = [0, 0.1, 9]; A.slot = 2; A.slots[2].equip(room.time); tick(30);
  const d = [0, (Bp.pos[1] + 1.0) - (A.pos[1] + 1.65), -7], l = Math.hypot(...d);
  room.message(A.id, { t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir: d.map((v) => v / l), trig: true, want: 2 }); tick(3);
  room.message(A.id, { t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir: d.map((v) => v / l), trig: false, want: 2 }); tick(1);
  ok(A.slots[2].def.id === 'ricochet' && room.grenades.bullets.length + (Bp.hp < 250 ? 1 : 0) >= 1, 'the server spawned a bullet'); tick(30);
  ok(Bp.hp === 250 - 24 && ca.msgs.some((m) => m.t === 'hit' && m.damage === 24), `the server applied 24 damage (hp ${Bp.hp})`);
  ok(cb.msgs.some((m) => m.t === 'snap') && cb.msgs.some((m) => m.t === 'shot' && m.w === 'ricochet'), 'others get the shot and snapshots'); }
// ---- grenade pickups + vortex online
{ const { GameRoom } = await import('../server/GameRoom.js'); const { loadArena } = await import('../server/world.js'); const { PICKUPS } = await import('../shared/pickups.js'); const arena = loadArena();
  const room = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, dm: { minPlayers: 2, countdown: 0.1 } });
  const mkC = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); } }), ca = mkC(), cb = mkC();
  const A = room.join(ca, { name: 'A', loadout: { utility1: 'vortex_grenade', utility2: 'frag_grenade' } }), Bp = room.join(cb, { name: 'B', loadout: {} });
  const tick = (n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); }; tick(20);
  ok(room.pickups.items.filter((i) => i.type === 'grenade').length === 8 && PICKUPS.grenade.count === 8, 'eight grenade pickups are scattered around the map');
  const g = room.pickups.items.find((i) => i.type === 'grenade');
  A.pos = [g.x, g.y + 0.05, g.z]; tick(3); ok(!ca.msgs.some((m) => m.t === 'pk' && m.type === 'grenade') && room.pickups.items.some((i) => i.id === g.id), 'with both grenades still in hand it is left alone');
  A.slots[4].mag = 0; tick(3); ok(A.slots[4].mag === 1 && ca.msgs.some((m) => m.t === 'pk' && m.type === 'grenade' && m.slot === 4), 'a thrown grenade is given back');
  ok(!room.pickups.items.some((i) => i.id === g.id), 'the pickup is used up (and comes back later)');
  // vortex: the server tells a player in range to reel in
  const sp = arena.spawns[0]; Bp.pos = [sp.x, sp.y, sp.z]; A.pos = [sp.x + 30, sp.y, sp.z]; room.grenades.projs.push({ id: 900, kind: 'vortex', ownerId: A.id, age: 0, resting: true, pos: [sp.x + 0.5, sp.y + 0.12, sp.z + 1.5], vel: [0, 0, 0] }); tick(70);
  const pm = cb.msgs.find((m) => m.t === 'pull'); ok(pm && pm.max === 10 && pm.g.length === 3 && pm.speed > 0, 'a player 2 m away gets a pull message'); }
// ---- the player really moves: within 5 m you arrive on the grenade, from farther you travel 10 m
{ const { PlayerController } = await import('../public/js/player/PlayerController.js');
  const go = (gz) => { const p = new PlayerController(new CollisionWorld()); p.pos = [0, 0, 0]; p.startPull([0, 0.9, gz], 10, 32); for (let i = 0; i < 120 && p.grapple; i++) p.update(1 / 60, { forward: 0, strafe: 0, jump: false, yaw: 0 }); return -p.pos[2]; };
  ok(Math.abs(go(-3) - 3) < 0.3, `3 m away: pulled right onto the grenade (${go(-3).toFixed(2)} m travelled)`);
  ok(Math.abs(go(-12) - 10) < 0.3, `12 m away: pulled 10 m closer (${go(-12).toFixed(2)} m travelled)`); }
// ---- accurate hitboxes: rays hit the real ramp wedge, not invisible skirts; player boxes follow the model
{ const w = new CollisionWorld(); w.addRamp(0, 0, '+z', 6, 4, 0, 6);          // 45 degree ramp: low end z=0, high end z=6 (6 m tall), x from -2 to 2
  const up = (o, d) => w.raycast(o, d, 100);
  let h = up([0, 3, 12], [0, 0, -1]); ok(h && Math.abs(h.dist - 6) < 1e-6 && h.normal[2] === 1, `the tall back face is hit exactly at the face (${h?.dist})`);
  h = up([2.3, 1, -3], [0, 0, 1]); ok(!h, 'a shot passing 0.3 m beside the ramp misses (no invisible skirt)');
  h = up([4, 1, 3], [-1, 0, 0]); ok(h && Math.abs(h.dist - 2) < 1e-6 && h.normal[0] === 1, 'a shot into the side face below the slope hits the side at x = 2');
  h = up([4, 5, 3], [-1, 0, 0]); ok(!h, 'a shot above the slope passes over it');
  h = up([0, 5, 0], [0, -1, 0]); ok(h && Math.abs(h.point[1]) < 1e-6 || h && h.point[1] <= 0.01, 'straight down onto the low end lands on the floor level');
  h = up([0, 10, 3], [0, -1, 0]); ok(h && Math.abs(h.point[1] - 3) < 1e-6 && h.normal[1] > 0.6 && h.normal[2] < 0, `the slope top is hit at its true height (${h?.point[1]})`);
  h = up([0, 1, 12], [0, 0, -1]); ok(h && Math.abs(h.dist - 6) < 1e-6, 'low shots hit the back face too'); }
{ const { playerHitboxes } = await import('../shared/combat.js'); const st = playerHitboxes(0, 0, 0, false), cr = playerHitboxes(0, 0, 0, true);
  ok(st.length === 3 && st.filter((b) => b.zone === 'head').length === 1, 'legs, torso and head boxes');
  ok(Math.max(...st.map((b) => b.max[2])) <= 0.15 + 1e-9, 'the body is only as deep as the model (0.3 m), not 0.44 m');
  ok(Math.abs(Math.max(...cr.map((b) => b.max[1])) - 1.15) < 1e-9, 'crouched height matches the squashed model'); }
// ---- shockwave shove: 10 m straight away from the grenade
{ const { PlayerController } = await import('../public/js/player/PlayerController.js');
  const p = new PlayerController(new CollisionWorld()); p.pos = [0, 0, 0]; p.startShove([0, 0.9, 3], 10, 32);
  for (let i = 0; i < 120 && p.grapple; i++) p.update(1 / 60, { forward: 0, strafe: 0, jump: false, yaw: 0 });
  ok(Math.abs(-p.pos[2] - 10) < 0.5 && Math.abs(p.pos[0]) < 0.2, `shoved ~10 m directly away (${(-p.pos[2]).toFixed(2)} m)`); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
