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
  const b = sys.bullets[0]; ok(b && b.vel[2] < -50, 'the bullet flies at ~60 m/s');
  run(sys, 0.3); ok(sys.bullets.length === 1 && sys.bullets[0].vel[2] > 50 && sys.bullets[0].bounces >= 1, 'it bounces straight back off a wall'); }
// 4 bounces then gone: two parallel walls
{ const w = new CollisionWorld(); w.addBox([-5, 0, -9], [5, 6, -8], 'wall'); w.addBox([-5, 0, 8], [5, 6, 9], 'wall'); const { sys } = mk([], w);
  sys.shoot('a', [0, 1.5, 0], [0, 0, -1], B);
  let max = 0; for (let t = 0; t < 6.5; t += 1 / 60) { sys.update(1 / 60); if (sys.bullets[0]) max = Math.max(max, sys.bullets[0].bounces); }
  ok(max === 4, `it bounces 4 times (${max})`); ok(sys.bullets.length === 0, 'and then despawns'); }
// life limit in open space
{ const { sys } = mk(); sys.shoot('a', [0, 1.5, 0], [0, 0.02, -1], B); run(sys, 5); ok(sys.bullets.length <= 1, 'sanity'); run(sys, 2); ok(sys.bullets.length === 0, 'despawns after its time or by leaving the map'); }
// floor bounce
{ const { sys } = mk(); sys.shoot('a', [0, 1.5, 0], [0, -0.5, -1], B); run(sys, 0.5); ok(sys.bullets[0] && sys.bullets[0].vel[1] > 0 && sys.bullets[0].pos[1] >= 0, 'it bounces off the floor'); }
// players: damage, headshot, owner immunity until a bounce
{ const t = T('t', 0, -10), { sys, log } = mk([t]); sys.shoot('a', [0, 1.0, 0], [0, 0, -1], B); run(sys, 0.5);
  ok(log.length === 1 && log[0][0] === 't' && log[0][1] === 24 && log[0][3] === 'bounce' && sys.bullets.length === 0, 'a body hit does 24 and removes the bullet'); }
{ const t = T('t', 0, -10), { sys, log } = mk([t]); sys.shoot('a', [0, 1.6, 0], [0, 0, -1], B); run(sys, 0.5); ok(log[0] && log[0][1] === 36, `a headshot does x1.5 (${log[0]?.[1]})`); }
{ const me = T('a', 0, -3), w = new CollisionWorld(); w.addBox([-5, 0, -9], [5, 6, -8], 'wall'); const { sys, log } = mk([me], w);
  sys.shoot('a', [0, 1.0, 0], [0, 0, -1], B); run(sys, 0.15); ok(log.length === 0, 'it cannot hit its owner before bouncing');
  run(sys, 1); ok(log.some((l) => l[0] === 'a'), 'after bouncing it can hit the owner'); }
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
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
