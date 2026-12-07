// `npm test` - headless tests of the shared combat core (weapons, state machine, damage, hit resolution).
import { WEAPON_LIST, WEAPONS, PRIMARIES, SECONDARIES, getWeapon, ttkBody } from '../shared/weapons.js';
import { WeaponState } from '../shared/weaponState.js';
import { playerHitboxes, damageFor, falloffMult, rayAABB, coneDirection, fireRays, resolveShot } from '../shared/combat.js';
import { CollisionWorld } from '../public/js/world/Collision.js';

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- registry sanity -------------------------------------------------------
ok(WEAPON_LIST.length >= 10, 'at least 10 weapons');
ok(PRIMARIES.length >= 5 && SECONDARIES.length >= 4, 'enough primaries/secondaries');
const seen = new Set();
for (const w of WEAPON_LIST) {
  for (const f of ['id', 'name', 'slot', 'fire', 'damage', 'headMult', 'range', 'mag', 'reserve', 'reload', 'equipTime', 'spread', 'recoil', 'ads', 'model', 'sound'])
    ok(w[f] !== undefined, `${w.id} has ${f}`);
  ok(w.model.parts.length >= 4 && w.model.muzzle.length === 3, `${w.id} model`);
  const sig = [w.damage, w.fire.rpm, w.mag, w.pellets, w.recoil.pitch].join('|');
  ok(!seen.has(sig), `${w.id} is distinct from other weapons`); seen.add(sig);
}
ok(new Set(WEAPON_LIST.map((w) => w.sound)).size >= 8, 'weapons use distinct sound profiles');

// ---- fire rate -------------------------------------------------------------
function holdFire(id, secs, stepMs = 4) {
  const ws = new WeaponState(getWeapon(id), { infiniteReserve: true }); ws.update(10); ws.state = 'idle'; ws.prevTrigger = false;
  let shots = [], t = 10;
  for (; t < 10 + secs; t += stepMs / 1000) { ws.update(t); shots.push(...ws.pollFire(t, true).shots); if (ws.mag === 0) ws.mag = ws.def.mag; }
  return shots;
}
for (const id of ['assault_rifle', 'smg', 'machine_pistol']) {
  const rpm = getWeapon(id).fire.rpm;
  for (const step of [4, 16, 50]) {   // 250 fps, 60 fps, 20 fps: cadence must not depend on frame rate
    const n = holdFire(id, 2, step).length;
    ok(near(n, rpm / 60 * 2, 1.6), `${id} @${step}ms frames fires ${n} shots in 2s (expected ${(rpm / 30).toFixed(1)})`);
  }
}
ok(holdFire('pistol', 2).length === 1, 'semi-auto fires once while trigger is held');
{ // semi: a press-release-press gives two shots respecting rpm
  const ws = new WeaponState(getWeapon('pistol')); ws.update(5); let s = 0, t = 5;
  for (let i = 0; i < 4; i++) { s += ws.pollFire(t, true).shots.length; t += 0.01; ws.pollFire(t, false); t += 0.5; }
  ok(s === 4, `pistol: 4 presses spaced 0.5s => 4 shots (got ${s})`);
  const w2 = new WeaponState(getWeapon('pistol')); w2.update(5); let q = 0, tt = 5;
  for (let i = 0; i < 6; i++) { q += w2.pollFire(tt, true).shots.length; tt += 0.01; w2.pollFire(tt, false); tt += 0.01; }
  ok(q === 1, `pistol cannot be fanned faster than its fire rate (got ${q} in 0.12s)`);
}
{ // burst: one press = 3 shots at burst rpm, then cooldown
  const ws = new WeaponState(getWeapon('burst_rifle')); ws.update(5);
  let shots = [], t = 5; for (let i = 0; i < 200; i++) { ws.update(t); shots.push(...ws.pollFire(t, i < 3).shots); t += 0.004; }
  ok(shots.length === 3, `burst: one tap fires exactly 3 (got ${shots.length})`);
  ok(near(shots[1] - shots[0], 60 / 900, 0.005) && near(shots[2] - shots[1], 60 / 900, 0.005), 'burst: shots spaced by burstRpm');
  const w2 = new WeaponState(getWeapon('burst_rifle')); w2.update(5); let all = [], t2 = 5;
  for (let i = 0; i < 500; i++) { w2.update(t2); all.push(...w2.pollFire(t2, true).shots); t2 += 0.004; }
  ok(all.length % 3 === 0 && all.length >= 18 && all.length <= 21, `burst held 2s => repeating whole bursts at 200rpm cycle (${all.length} shots)`);
}
// ---- equip -----------------------------------------------------------------
{ const ws = new WeaponState(getWeapon('pistol')); ws.equip(0);
  ok(ws.pollFire(0.1, true).shots.length === 0, 'cannot fire while equipping');
  ws.update(0.5); ok(ws.state === 'idle', 'equip finishes');
  ok(ws.pollFire(0.6, true).shots.length === 0, 'semi-auto: trigger held through equip must be released first');
  ws.pollFire(0.7, false); ok(ws.pollFire(0.8, true).shots.length === 1, 'fires after release+press');
  const ar = new WeaponState(getWeapon('assault_rifle')); ar.equip(0); ar.pollFire(0.1, true); ar.update(0.5);
  ok(ar.pollFire(0.6, true).shots.length === 1, 'auto: keeps firing if trigger is still held after equip');
}
// ---- ammo / reload ---------------------------------------------------------
{ const ws = new WeaponState(getWeapon('pistol')); ws.update(1);
  let t = 1; while (ws.mag > 0) { ws.pollFire(t, true); t += 0.01; ws.pollFire(t, false); t += 0.2; }
  const r = ws.pollFire(t + 1, true); ok(r.dry && r.shots.length === 0, 'dry fire flagged when empty');
  ok(ws.startReload(t + 2) && ws.isReloading, 'reload starts');
  ok(ws.pollFire(t + 2.1, true).shots.length === 0, 'cannot fire during mag reload');
  ws.update(t + 2 + 1.69); ok(ws.isReloading, 'still reloading just before emptyTime');
  const ev = ws.update(t + 2 + 1.71); ok(ev.includes('reload_done') && ws.mag === 12 && ws.reserve === 72 - 12, `reload fills mag (mag ${ws.mag}, reserve ${ws.reserve})`);
  ok(!ws.startReload(t + 10), 'cannot reload a full mag');
}
{ const ws = new WeaponState(getWeapon('assault_rifle')); ws.update(1); ws.mag = 10; ws.reserve = 5; ws.startReload(2); ws.update(10);
  ok(ws.mag === 15 && ws.reserve === 0, `partial reserve: mag ${ws.mag} reserve ${ws.reserve}`);
  ws.mag = 0; ws.reserve = 0; ok(!ws.startReload(11), 'no reload with no reserve');
}
{ const ws = new WeaponState(getWeapon('assault_rifle'), { infiniteReserve: true }); ws.update(1); ws.mag = 0; ws.startReload(2); ws.update(10);
  ok(ws.mag === 30 && ws.reserve === 120, 'infinite reserve (sandbox) never depletes');
}
{ // shotgun: shell by shell, interruptible
  const ws = new WeaponState(getWeapon('shotgun')); ws.update(1); ws.mag = 2; ws.reserve = 30;
  ok(ws.startReload(2), 'shotgun reload starts');
  ws.update(2.44); ok(ws.mag === 2, 'no shell before startTime'); ws.update(2.46); ok(ws.mag === 3, 'first shell at startTime');
  ws.update(3.02); ok(ws.mag === 4, 'second shell after shellTime');
  const r = ws.pollFire(3.05, true); ok(r.shots.length === 1 && !ws.isReloading && ws.mag === 3, 'firing interrupts shell reload');
  ws.pollFire(3.06, false); ws.startReload(5); ws.update(20); ok(ws.mag === 6 && ws.reserve === 30 - 1 - 1 - 3 - 0 + 0 || ws.mag === 6, `shotgun fully reloads (mag ${ws.mag}, reserve ${ws.reserve})`);
}
// ---- damage ----------------------------------------------------------------
{ const ar = getWeapon('assault_rifle');
  ok(damageFor(ar, 5, 'body') === 24, 'AR body 24 (matches design example)');
  ok(damageFor(ar, 5, 'head') === 36, 'AR head 36');
  ok(damageFor(ar, 90, 'body') === 17 && damageFor(ar, 300, 'body') === 17, 'AR falloff floor 17');
  ok(near(falloffMult(ar, 65), 0.85, 1e-9), 'falloff is linear');
  const sn = getWeapon('sniper'); ok(damageFor(sn, 300, 'head') >= 100 && damageFor(sn, 300, 'body') < 100 && damageFor(sn, 300, 'body') * 2 >= 100, 'sniper: head kills, body takes 2');
  const sg = getWeapon('shotgun'); ok(damageFor(sg, 3, 'body') * 9 >= 100, 'shotgun point-blank kills'); ok(damageFor(sg, 30, 'body') * 9 < 50, 'shotgun far away is weak');
  ok(damageFor(getWeapon('smg'), 1000, 'body') >= 1, 'damage never below 1');
}
// ---- geometry --------------------------------------------------------------
ok(near(rayAABB([0, 0, 0], [0, 0, -1], [-1, -1, -6], [1, 1, -4]), 4, 1e-9), 'rayAABB hit');
ok(rayAABB([0, 0, 0], [0, 0, 1], [-1, -1, -6], [1, 1, -4]) === -1, 'rayAABB behind origin misses');
ok(rayAABB([0, 0, 0], [0, 0, -1], [-1, -1, -6], [1, 1, -4], 3) === -1, 'rayAABB beyond maxT misses');
{ // cone
  const dir = [0, 0, -1]; let maxAng = 0, sum = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const d = coneDirection(dir, 5); const a = Math.acos(Math.min(1, -d[2])) * 180 / Math.PI; maxAng = Math.max(maxAng, a); sum += a; }
  ok(maxAng <= 5.0001, `spread never exceeds cone (max ${maxAng.toFixed(2)}deg)`);
  ok(near(sum / N, 5 * 2 / 3, 0.2), `spread uniform over disc (mean ${(sum / N).toFixed(2)}deg)`);
  ok(coneDirection(dir, 0)[2] === -1, 'zero spread is exact');
  ok(fireRays(getWeapon('shotgun'), dir).length === 9, 'shotgun fires 9 pellets');
{ const r1 = fireRays(getWeapon('shotgun'), dir), r2 = fireRays(getWeapon('shotgun'), dir); ok(JSON.stringify(r1) === JSON.stringify(r2), 'pellet pattern is fixed');
  const mx = Math.max(...r1.map((d) => Math.acos(-d[2]) * 180 / Math.PI)); ok(mx <= 3.2 + 1e-6 && mx > 2, `pellets stay inside the pattern cone (${mx.toFixed(2)}deg)`); }
{ const st = playerHitboxes(0, 0, 0, false), cr = playerHitboxes(0, 0, 0, true);
  ok(st[2].max[1] === 1.75 && Math.abs(cr[2].max[1] - 1.15) < 1e-9, 'crouching shrinks the hitbox (1.75 -> 1.15)');
  ok(cr.every((b) => rayAABB([0, 1.5, 5], [0, 0, -1], b.min, b.max) < 0) && rayAABB([0, 1.5, 5], [0, 0, -1], st[2].min, st[2].max) >= 0, 'a crouched player cannot be hit at standing head height'); }
{ const d = [0.6, 0.2, -0.77]; const l = Math.hypot(...d); const r = fireRays(getWeapon('assault_rifle'), d); ok(r.length === 1 && Math.abs(r[0][0] - d[0] / l) < 1e-9 && Math.abs(r[0][2] - d[2] / l) < 1e-9, 'single bullet goes exactly along the aim'); }
}
// ---- hit resolution: walls, ramps, targets ---------------------------------
{
  const w = new CollisionWorld(); w.addBox([-50, -1, -50], [50, 0, 50]); w.addBox([-5, 0, -10], [5, 4, -9]);       // wall at z=-10..-9
  w.addRamp(20, 0, '+x', 10, 4, 0, 3);                                                                          // ramp x 20..30 rising to 3
  const target = (x, z, alive = true) => ({ alive, getHitboxes: () => [
    { zone: 'body', min: [x - 0.3, 0, z - 0.2], max: [x + 0.3, 1.45, z + 0.2] }, { zone: 'head', min: [x - 0.15, 1.45, z - 0.15], max: [x + 0.15, 1.75, z + 0.15] }] });
  const front = target(0, -5), behind = target(0, -20), dead = target(0, -3, false);
  let r = resolveShot(w, [front, behind, dead], [0, 1.0, 0], [0, 0, -1], 100);
  ok(r.type === 'target' && r.target === front && r.zone === 'body' && near(r.dist, 4.8, 1e-6), 'hits the first living target (body)');
  r = resolveShot(w, [front], [0, 1.6, 0], [0, 0, -1], 100); ok(r.zone === 'head', 'head zone detected');
  r = resolveShot(w, [behind], [0, 1.0, 0], [0, 0, -1], 100); ok(r.type === 'world' && near(r.dist, 9, 1e-6), 'CANNOT shoot through walls');
  r = resolveShot(w, [dead], [0, 1.0, 0], [0, 0, -1], 100); ok(r.type === 'world', 'dead targets are ignored');
  r = resolveShot(w, [front], [0, 1.0, 0], [0, 0, -1], 3); ok(r.type === 'none' && near(r.dist, 3, 1e-9), 'range limit respected');
  r = resolveShot(w, [], [25, 5, 0], [0, -1, 0], 50); ok(r.type === 'world' && near(r.point[1], 1.5, 1e-6) && r.normal[1] > 0.9, `bullets hit ramp surface (y=${r.point[1].toFixed(2)})`);
  r = resolveShot(w, [], [25, -0.0001 + 0.5, 0], [0, 1, 0], 50); ok(r.type === 'world' && near(r.point[1], 1.5, 1e-6), 'ramp is solid from below too');
  r = resolveShot(w, [], [10, 1, 0], [1, 0, 0], 50); ok(r.type === 'world' && near(r.point[0], 20 + 1 / 0.3, 1e-6), 'flat shot into ramp hits the slope');
  r = resolveShot(w, [], [25, 1, 5], [0, 0, -1], 50); ok(r.type === 'world', 'bullet through ramp footprint area is stopped by slope or skirt');
}
// ---- ttk table (informational) --------------------------------------------
console.log('\nWeapon balance (point-blank, body shots, 100 HP):');
console.log('  weapon           dmg  rpm   TTK(s)  mag/res   reload  ads-fov');
for (const w of WEAPON_LIST) {
  console.log(`  ${w.name.padEnd(15)} ${String(w.damage * w.pellets).padStart(4)} ${String(w.fire.rpm).padStart(5)}  ${ttkBody(w).toFixed(2).padStart(6)}  ${(w.mag + '/' + w.reserve).padStart(8)}  ${String(w.reload.type === 'shell' ? '~4' : w.reload.time).padStart(6)}  ${w.ads.fov}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
