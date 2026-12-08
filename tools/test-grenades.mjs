import { GrenadeSystem, GRENADES } from '../shared/projectiles.js';
import { CollisionWorld } from '../public/js/world/Collision.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const mk = (targets, world = new CollisionWorld(), log = []) => {
  const sys = new GrenadeSystem({ world, getTargets: () => targets, hooks: {
    damage: (id, a, o, k) => log.push(['dmg', id, a, o, k]), impulse: (id, v) => log.push(['imp', id, v]), push: (id, g, dist, sp) => log.push(['push', id, g, dist, sp]), flash: (id, s) => log.push(['flash', id, s]), boom: (e) => log.push(['boom', e.kind, e.pos]), pull: (id, g, max, sp) => log.push(['pull', id, g, max, sp]) } });
  return { sys, log };
};
const run = (sys, sec) => { for (let t = 0; t < sec; t += 1 / 30) sys.update(1 / 30); };
const T = (id, x, z, extra = {}) => ({ id, pos: [x, 0, z], alive: true, dir: [0, 0, -1], ...extra });

// physics: arcs, lands, bounces, rests on the floor
{ const { sys } = mk([]); sys.throw('a', 'frag', [0, 1.6, 0], [0, 0, -1]); const g = sys.projs[0];
  run(sys, 0.4); ok(g.pos[2] < -4 && g.pos[1] < 1.6 && g.pos[1] > 0, 'grenade flies forward in an arc');
  run(sys, 1.5); ok(sys.projs.length === 1 && g.pos[1] >= 0.11 && g.pos[1] < 0.5 && g.resting, 'it lands and rests on the floor'); }
// bounces off a wall instead of passing through
{ const w = new CollisionWorld(); w.addBox([-5, 0, -8.5], [5, 6, -8], 'wall'); const { sys } = mk([], w);
  sys.throw('a', 'frag', [0, 1.6, 0], [0, 0.1, -1]); const g = sys.projs[0]; run(sys, 1.5); ok(g.pos[2] > -8, `wall stops the grenade (z ${g.pos[2].toFixed(2)})`); }
// frag: fuse, damage falloff, line of sight, self damage, outside radius
{ const w = new CollisionWorld(); w.addBox([4, 0, -3], [4.5, 4, 3], 'wall');
  const near = T('near', 1, -8), far = T('far', 4, -8), out = T('out', 20, -8), blocked = T('blocked', 7, -8), me = T('me', 0, -7.5);
  w.addBox([2.5, 0, -9], [3, 3, -7], 'cover');
  const { sys, log } = mk([near, far, out, blocked, me], w);
  sys.projs.push({ id: 99, kind: 'frag', ownerId: 'me', age: 0, resting: true, bounced: true, pos: [0, 0.12, -8], vel: [0, 0, 0] });
  run(sys, 2.2); ok(!log.some((l) => l[0] === 'boom'), 'frag waits for its fuse'); run(sys, 0.4);
  ok(log.some((l) => l[0] === 'boom' && l[1] === 'frag'), 'frag explodes after the fuse');
  const d = Object.fromEntries(log.filter((l) => l[0] === 'dmg').map((l) => [l[1], l[2]]));
  ok(d.near > 150 && d.near <= 320, `close target takes heavy damage (${d.near})`);
  ok(d.me > 0 && d.me <= 160, `thrower takes reduced self damage (${d.me})`);
  ok(d.far === undefined, 'cover blocks the blast'); ok(d.out === undefined && d.blocked === undefined, 'out of radius / behind walls: no damage');
  ok(log.filter((l) => l[0] === 'dmg').every((l) => l[3] === 'me' && l[4] === 'frag'), 'damage is credited to the thrower'); }
// frag: the more rays a player absorbs, the more damage - damage falls steadily with distance, walls block rays
{ const ts = [T('d1', 0, -9), T('d2', 0, -10), T('d3', 0, -12), T('d5', 0, -14), T('d8', 0, -17)];
  const { sys, log } = mk(ts);
  sys.projs.push({ id: 5, kind: 'frag', ownerId: 'x', age: 0, resting: true, pos: [0, 0.12, -8], vel: [0, 0, 0] }); run(sys, 2.6);
  const d = Object.fromEntries(log.filter((l) => l[0] === 'dmg').map((l) => [l[1], l[2]]));
  ok(d.d1 > d.d2 && d.d2 > d.d3 && d.d3 > d.d5 && d.d5 > d.d8 && d.d8 >= 1, `damage drops with distance (${d.d1} > ${d.d2} > ${d.d3} > ${d.d5} > ${d.d8})`);
  ok(d.d1 >= 250 && d.d8 < 25, 'right next to it is deadly (250 HP), far away is a scratch'); }
// frag rays stop at the blast radius (9 m): nobody beyond it takes damage, someone just inside still does
{ const inside = T('in', 0, -8 - 8.5), outside = T('out', 0, -8 + 9.6); const { sys, log } = mk([inside, outside]);
  sys.projs.push({ id: 6, kind: 'frag', ownerId: 'x', age: 0, resting: true, pos: [0, 0.12, -8], vel: [0, 0, 0] }); run(sys, 2.6);
  const d = Object.fromEntries(log.filter((l) => l[0] === 'dmg').map((l) => [l[1], l[2]]));
  ok(d.in > 0 && d.out === undefined, `rays end at the radius (inside ${d.in}, outside ${d.out})`); }
// shockwave (the vortex reversed): everyone in range is shoved 10 m straight away, nobody hurt
{ const a = T('a', 2, -8), b = T('b', 0, -12), far = T('far', 40, 0), wall = T('wall', 0, -22); const w = new CollisionWorld(); w.addBox([-1, 0, -17], [1, 4, -16.5], 'cover');
  const { sys, log } = mk([a, b, far, wall], w);
  sys.projs.push({ id: 1, kind: 'shockwave', ownerId: 'x', age: 0, resting: true, pos: [0, 0.12, -8], vel: [0, 0, 0] }); run(sys, 2);
  const ps = Object.fromEntries(log.filter((l) => l[0] === 'push').map((l) => [l[1], l]));
  ok(ps.a && ps.b && ps.a[3] === 10 && ps.a[4] === 32, 'targets within 18 m are shoved 10 m at 32 m/s (as strong as the vortex)');
  ok(!ps.far && !ps.wall, 'out of range or behind cover: unaffected'); ok(!log.some((l) => l[0] === 'dmg'), 'no damage'); }
// flash: only if looking at it
{ const look = T('look', 0, 0, { dir: [0, 0, -1] }), away = T('away', 1, 0, { dir: [0, 0, 1] }), far = T('far', 0, 80);
  const { sys, log } = mk([look, away, far]); sys.projs.push({ id: 1, kind: 'flash', ownerId: 'x', age: 0, resting: true, pos: [0, 1.4, -6], vel: [0, 0, 0] }); run(sys, 2);
  const f = Object.fromEntries(log.filter((l) => l[0] === 'flash').map((l) => [l[1], l[2]]));
  ok(f.look > 2, `player looking at the flash is blinded (${f.look}s)`); ok(f.away === undefined, 'player looking away is not blinded'); ok(f.far === undefined, 'too far away: not blinded'); }
// smoke: lingers then disappears; incendiary: burns on impact, only inside, then dies
{ const { sys, log } = mk([]); sys.projs.push({ id: 1, kind: 'smoke', ownerId: 'x', age: 0, resting: true, pos: [0, 0.12, -5], vel: [0, 0, 0] });
  run(sys, 1.5); ok(sys.zones.length === 1 && sys.zones[0].kind === 'smoke', 'smoke cloud forms'); run(sys, 9); ok(sys.zones.length === 0, 'smoke clears'); }
{ const inside = T('in', 1, -10), outside = T('out', 6, -10); const { sys, log } = mk([inside, outside]);
  sys.throw('o', 'incendiary', [0, 1.6, 0], [0, -0.2, -1]); const t0 = sys.time; run(sys, 1.6);
  ok(log.some((l) => l[0] === 'boom' && l[1] === 'incendiary'), 'incendiary ignites on first impact (no fuse wait)');
  const z = sys.zones[0]; ok(z && z.kind === 'fire', 'fire zone created');
  inside.pos[0] = z.pos[0]; inside.pos[2] = z.pos[2]; outside.pos[0] = z.pos[0] + 8; outside.pos[2] = z.pos[2];
  run(sys, 2); const burns = log.filter((l) => l[0] === 'dmg' && l[1] === 'in'); ok(burns.length >= 5 && burns.every((b) => b[2] === 3 && b[4] === 'incendiary'), `standing in fire hurts (${burns.length} ticks)`);
  ok(!log.some((l) => l[0] === 'dmg' && l[1] === 'out'), 'outside the fire is safe'); run(sys, 6); ok(sys.zones.length === 0, 'fire burns out'); }
// burning is a damage-over-time: it carries on after you step out of the fire, then stops
{ const guy = T('g', 0, -10); const { sys, log } = mk([guy]); sys.throw('o', 'incendiary', [0, 1.6, 0], [0, -0.2, -1]); run(sys, 1.6);
  const z = sys.zones[0]; guy.pos[0] = z.pos[0]; guy.pos[2] = z.pos[2]; run(sys, 1.5);
  guy.pos[0] = z.pos[0] + 20; const n0 = log.filter((l) => l[0] === 'dmg').length; run(sys, 1.5);
  const after = log.filter((l) => l[0] === 'dmg').length - n0; ok(after >= 2, `after leaving the fire you keep burning (${after} more ticks)`);
  run(sys, 3); const n1 = log.filter((l) => l[0] === 'dmg').length; run(sys, 3); ok(log.filter((l) => l[0] === 'dmg').length === n1 && sys.burning.size === 0, 'the burning stops about 4 s after leaving');
  const b2 = T('d', 0, -10); const m2 = mk([b2]); m2.sys.burning.set('d', { until: 99, next: 0, ownerId: 'o' }); b2.alive = false; run(m2.sys, 0.2); ok(m2.sys.burning.size === 0, 'death puts the fire out'); }
ok(Object.keys(GRENADES).length === 6, 'six grenade kinds');
// vortex: sucks players toward it; within 5 m they arrive on it, farther they only travel 5 m
{ const w = new CollisionWorld(); w.addBox([-1, 0, -18], [1, 4, -17.5], 'cover');
  const a = T('a', 3, -8), b = T('b', 0, -2), far = T('far', 0, 30), behind = T('behind', 0, -22), { sys, log } = mk([a, b, far, behind], w);
  sys.projs.push({ id: 7, kind: 'vortex', ownerId: 'x', age: 0, resting: true, pos: [0, 0.12, -8], vel: [0, 0, 0] }); run(sys, 2.5);
  const pulls = Object.fromEntries(log.filter((l) => l[0] === 'pull').map((l) => [l[1], l])); const d = (id) => pulls[id];
  ok(d('a') && d('b') && d('a')[3] === 10, 'players in range are pulled (max 10 m)');
  ok(!d('far') && !d('behind'), 'players out of range, or behind a wall, are not pulled');
  ok(!log.some((l) => l[0] === 'dmg'), 'the vortex deals no damage'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
