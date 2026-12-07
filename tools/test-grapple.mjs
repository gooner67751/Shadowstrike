// The grappling hook latches onto walls, players and grenades, and fires twice as often as before.
import { buildArenaForCompare } from './_cmp.mjs';
import { grappleHit, playerHitboxes } from '../shared/combat.js';
import { getWeapon } from '../shared/weapons.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const world = await buildArenaForCompare();
const dir = [0, 0, -1], o = [0, 1.6, 20];
const person = (x, z) => ({ alive: true, getHitboxes: () => playerHitboxes(x, 0, z, false) });

const wall = grappleHit(world, [], [], o, dir, 45);
ok(wall && wall.kind === 'world', 'hooks a wall / surface');
ok(grappleHit(world, [], [], [0, 1.6, 20], [0, 1, 0], 45) === null, 'nothing to hook = no hit');
const p = grappleHit(world, [person(0, 14)], [], o, dir, 45);
ok(p && p.kind === 'target' && Math.abs(p.dist - 6) < 1.2, 'hooks another player');
const g = grappleHit(world, [], [{ x: 0, y: 1.5, z: 15 }], o, dir, 45);
ok(g && g.kind === 'grenade' && Math.abs(g.dist - 5) < 0.2, 'hooks a grenade in mid-air');
ok(grappleHit(world, [person(0, 8)], [{ x: 0, y: 1.5, z: 15 }], o, dir, 45).kind === 'grenade', 'the nearer of grenade and player wins');
ok(grappleHit(world, [], [{ x: 3, y: 1.5, z: 15 }], o, dir, 45).kind === 'world', 'a grenade off to the side is missed');
ok(grappleHit(world, [], [{ x: 0, y: 1.5, z: 100 }], [0, 1.6, 20], dir, 45)?.kind !== 'grenade', 'a grenade behind is ignored');
ok(60 / getWeapon('grappling_hook').fire.rpm <= 2.3 && 60 / getWeapon('grappling_hook').fire.rpm > 2.2, 'grapple cooldown is 2.3 s');
// ---- never stuck in midair: a pull that makes no progress is released quickly
{ const { PlayerController } = await import('../public/js/player/PlayerController.js'); const { CollisionWorld } = await import('../public/js/world/Collision.js');
  const w = new CollisionWorld(); w.moveBox = () => ({ hitX: false, hitY: false, hitZ: false, onGround: false, stepDy: 0 });   // blocked without reporting a bump
  const p = new PlayerController(w); p.pos = [0, 10, 0]; p.startGrapple([0, 10, -30], [0, 0, 1], { speed: 26, maxTime: 3.5 });
  let t = 0; while (p.grapple && t < 5) { p.update(1 / 60, { forward: 0, strafe: 0, jump: false, yaw: 0 }); t += 1 / 60; }
  ok(!p.grapple && t < 0.8, `a blocked pull lets go after ${t.toFixed(2)} s, not 3.5 s`);
  const q = new PlayerController(new CollisionWorld()); q.pos = [0, 0, 0]; q.startGrapple([0, 0, -40], [0, 0, 1], { speed: 26, maxTime: 3.5 });
  ok(q.grapple.left < 3.5, 'the hook time is limited by the trip length'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
