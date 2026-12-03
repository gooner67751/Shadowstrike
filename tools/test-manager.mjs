// Headless tests of WeaponManager + Recoil + Health with mock targets (no browser needed).
import { WeaponManager } from '../public/js/combat/WeaponManager.js';
import { Recoil } from '../public/js/combat/Recoil.js';
import { Health } from '../public/js/combat/Health.js';
import { getWeapon, WEAPON_LIST } from '../shared/weapons.js';
import { CollisionWorld } from '../public/js/world/Collision.js';

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const near = (a, b, t) => Math.abs(a - b) <= t;

class Dummy { // mock target
  constructor(x, z) { this.x = x; this.z = z; this.health = new Health(100); }
  get alive() { return this.health.alive; }
  getHitboxes() { return [
    { zone: 'body', min: [this.x - 0.3, 0, this.z - 0.2], max: [this.x + 0.3, 1.45, this.z + 0.2] },
    { zone: 'head', min: [this.x - 0.15, 1.45, this.z - 0.15], max: [this.x + 0.15, 1.75, this.z + 0.15] }]; }
  takeDamage(a) { return this.health.takeDamage(a); }
}
const mkWorld = () => { const w = new CollisionWorld(); w.addBox([-80, -1, -80], [80, 0, 80]); return w; };
const idleIntent = { trigger: false, ads: false, reload: false, slot: 0, swap: false, wheel: 0 };
const grounded = { speedRatio: 0, onGround: true, crouching: false, sprinting: false, dead: false };
const seeded = (seed = 1) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

function mk(opts = {}) {
  const world = opts.world || mkWorld(), targets = opts.targets || [];
  const log = { shots: [], hits: [], empty: 0, reloads: 0, reloadDone: 0, switches: [] };
  const m = new WeaponManager({ world, targets, rng: seeded(opts.seed || 7), infiniteReserve: opts.infinite,
    hooks: { onShot: (e) => log.shots.push(e), onHit: (e) => log.hits.push(e), onEmpty: () => log.empty++, onReloadStart: () => log.reloads++, onReloadDone: () => log.reloadDone++, onSwitch: (d, s) => log.switches.push(s) } });
  m.setLoadout(opts.loadout || { primary: 'assault_rifle', secondary: 'pistol' }, 0);
  return { m, log, world, targets };
}
// run `secs` of simulated time at 120fps
function run(m, t0, secs, intent, aim, ps = grounded) { let t = t0; for (let i = 0; i < secs * 120; i++) { t += 1 / 120; m.update(1 / 120, t, intent, aim, ps); } return t; }
// one frame only (edge-triggered inputs like Q / wheel / R are single-frame in the real game)
function once(m, t, intent, aim, ps = grounded) { m.update(1 / 120, t + 1 / 120, intent, aim, ps); return t + 1 / 120; }
const aimAt = (y = 1.0) => ({ origin: [0, y, 0], dir: [0, 0, -1] });

// 1. Full-auto at a dummy while aiming down sights: accurate, exact damage, kills in 5 body shots
{ const d = new Dummy(0, -10); const { m, log } = mk({ targets: [d] });
  let t = run(m, 0, 0.8, { ...idleIntent, ads: true }, aimAt(1.0));
  ok(m.adsT === 1, 'ADS reaches full');
  t = run(m, t, 0.3, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  const dmgs = log.hits.map((h) => h.damage);
  ok(dmgs.length >= 1 && dmgs.every((x) => x === 24), `AR ADS body hits deal exactly 24 (got ${[...new Set(dmgs)]})`);
  ok(d.health.hp === 100 - 24 * Math.min(dmgs.length, 5) || !d.alive, 'dummy HP matches damage dealt');
  run(m, t, 0.5, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  ok(!d.alive && log.hits.some((h) => h.killed), 'dummy dies and the hit is flagged as a kill');
  ok(m.stats.kills === 1, 'kill stat recorded');
}
// 2. Headshot multiplier
{ const d = new Dummy(0, -10); const { m, log } = mk({ targets: [d] });
  let t = run(m, 0, 0.6, { ...idleIntent, ads: true }, aimAt(1.6));
  run(m, t, 0.08, { ...idleIntent, ads: true, trigger: true }, aimAt(1.6));
  ok(log.hits.length >= 1 && log.hits[0].head && log.hits[0].damage === 36, `headshot = 36 (got ${log.hits[0]?.damage})`);
  ok(m.stats.headshots >= 1 && m.stats.headDamage >= 36, 'headshot stats');
}
// 3. Walls block bullets; hip-fire spreads
{ const w = mkWorld(); w.addBox([-5, 0, -6], [5, 4, -5]); const d = new Dummy(0, -10); const { m, log } = mk({ world: w, targets: [d] });
  let t = run(m, 0, 0.6, { ...idleIntent, ads: true }, aimAt(1.0));
  run(m, t, 0.5, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  ok(log.hits.length === 0 && d.alive && d.health.hp === 100, 'no damage through a solid wall');
  ok(log.shots.length > 0 && log.shots[0].rays[0].hit.type === 'world', 'tracer ends on the wall');
}
{ const d = new Dummy(0, -30); const { m, log } = mk({ targets: [d] });
  run(m, 0, 1.5, { ...idleIntent, trigger: true }, aimAt(1.0));
  ok(m.stats.shotsFired > 5 && m.stats.shotsHit < m.stats.shotsFired, `hip-fire at 30m misses some (hit ${m.stats.shotsHit}/${m.stats.shotsFired})`);
}
// 4. Owner is never hit by own bullets
{ const me = new Dummy(0, 0); const { m } = mk({ targets: [me] }); m.owner = me;
  run(m, 0, 0.5, { ...idleIntent, trigger: true }, { origin: [0, 1.0, 0], dir: [0, 0, -1] });
  ok(me.health.hp === 100, 'cannot damage yourself');
}
// 5. Ammo, auto-reload, reserve
{ const { m, log } = mk({ loadout: { primary: 'smg', secondary: 'pistol' } });
  let t = run(m, 0, 3, { ...idleIntent, trigger: true }, aimAt());
  ok(log.reloads >= 1, 'auto-reloads when the magazine empties');
  ok(m.current.mag + m.current.reserve + m.stats.shotsFired === 32 + 160, `ammo conserved (mag ${m.current.mag} + reserve ${m.current.reserve} + fired ${m.stats.shotsFired})`);
}
{ const { m, log } = mk({ loadout: { primary: 'assault_rifle', secondary: 'pistol' } });
  m.current.mag = 0; m.current.reserve = 0;
  let td = run(m, 1, 0.1, idleIntent, aimAt()); run(m, td, 0.3, { ...idleIntent, trigger: true }, aimAt());
  ok(log.empty >= 1 && log.shots.length === 0, 'out of all ammo: dry click, no shots');
}
// 6. Manual reload, reload blocks firing, switching cancels it
{ const { m, log } = mk(); m.current.mag = 10;
  let t = run(m, 0, 0.6, idleIntent, aimAt());
  t = once(m, t, { ...idleIntent, reload: true }, aimAt());
  ok(m.current.isReloading && log.reloads === 1, 'R starts reload');
  t = run(m, t, 0.5, { ...idleIntent, trigger: true }, aimAt()); ok(log.shots.length === 0, 'cannot shoot while reloading');
  t = once(m, t, { ...idleIntent, slot: 2 }, aimAt());
  ok(m.slot === 2 && !m.slots[1].isReloading, 'switching cancels reload');
  ok(m.slots[1].mag === 10, 'cancelled reload leaves the magazine unchanged');
  t = run(m, t, 0.05, { ...idleIntent, trigger: true }, aimAt()); ok(log.shots.length === 0, 'cannot fire during equip time');
  t = run(m, t, 0.6, idleIntent, aimAt());
  t = once(m, t, { ...idleIntent, swap: true }, aimAt()); ok(m.slot === 1, 'Q swaps back to last weapon');
  t = once(m, t, { ...idleIntent, slot: 3 }, aimAt()); ok(m.slot === 1, 'empty utility slot ignored');
  t = run(m, t, 0.7, idleIntent, aimAt());
  once(m, t, { ...idleIntent, wheel: 1 }, aimAt()); ok(m.slot === 2, 'mouse wheel cycles weapons');
}
// 7. Recoil: kick, mouse compensation, recovery
{ const r = new Recoil(), ar = getWeapon('assault_rifle'); r.kick(ar, 0, () => 0.5);
  ok(r.pitch > 0, 'recoil kicks the view up');
  const before = r.pitch; const rem = r.compensate(-before * 0.5, 0);
  ok(near(r.pitch, before * 0.5, 1e-9) && near(rem.dPitch, 0, 1e-9), 'pulling down consumes recoil instead of moving your base aim');
  const rem2 = r.compensate(-before, 0); ok(r.pitch === 0 && near(rem2.dPitch, -before * 0.5, 1e-9), 'extra pull beyond recoil goes to your aim');
  r.kick(ar, 0, () => 0.5); r.update(0.5, ar); r.update(0.5, ar); r.update(1, ar); ok(r.pitch < 1e-3, 'recoil recovers on its own');
  const r2 = new Recoil(); r2.yaw = 0.01; const out = r2.compensate(0, -0.004); ok(near(r2.yaw, 0.006, 1e-9) && near(out.dYaw, 0, 1e-9), 'horizontal recoil can be countered');
  const r3 = new Recoil(); r3.yaw = 0.01; const o3 = r3.compensate(0, 0.004); ok(r3.yaw === 0.01 && o3.dYaw === 0.004, 'moving WITH the recoil does not consume it');
  // per-weapon recoil differs
  const k = (id) => { const rr = new Recoil(); rr.kick(getWeapon(id), 0, () => 0.5); return rr.pitch; };
  ok(k('sniper') > k('assault_rifle') * 3 && k('smg') < k('assault_rifle'), 'weapons recoil differently');
  const a = new Recoil(), b = new Recoil(); a.kick(ar, 0); b.kick(ar, 1); ok(b.pitch < a.pitch, 'ADS reduces recoil');
}
// 8. A small random spread: well below the original values, widens when moving/jumping, tight when aiming
{ const { m } = mk(); const hip = m.spreadDeg(grounded), orig = m.current.def.spread.hip;
  ok(hip > 0 && hip < orig * 0.5, `hip spread is small (${hip.toFixed(2)} vs original ${orig})`);
  ok(m.spreadDeg({ ...grounded, speedRatio: 1 }) > hip, 'moving widens spread'); ok(m.spreadDeg({ ...grounded, onGround: false }) > hip, 'jumping widens spread');
  ok(m.spreadDeg({ ...grounded, crouching: true }) < hip, 'crouching tightens spread');
  m.adsT = 1; ok(m.spreadDeg(grounded) < hip * 0.3, 'ADS is nearly pinpoint');
  const { m: sh } = mk({ loadout: { primary: 'shotgun', secondary: 'pistol' } }); ok(sh.spreadDeg(grounded) >= 3.2, 'shotgun crosshair shows its pellet pattern width');
}
// 9. Identical aim -> identical shots (no dice), and recoil is a repeatable pattern
{ const fire = () => { const { m } = mk(); const rays = []; m.hooks.onShot = (e) => rays.push(e.rays.map((r) => r.dir ?? r)); let t = run(m, 0, 0.6, idleIntent, aimAt()); run(m, t, 0.8, { ...idleIntent, trigger: true }, aimAt()); return { rays, rp: m.recoil.pitch, ry: m.recoil.yaw }; };
  const A = fire(), B = fire(); ok(A.rays.length > 3, 'fired several shots'); ok(JSON.stringify(A) === JSON.stringify(B), 'two identical bursts with the same seed are identical');
}
// 10. Shotgun: 9 pellets aggregate into ONE hit, damage falls off with range
{ const near1 = new Dummy(0, -3); const { m, log } = mk({ targets: [near1], loadout: { primary: 'shotgun', secondary: 'pistol' } });
  let t = run(m, 0, 0.8, { ...idleIntent, ads: true }, aimAt(1.0));
  run(m, t, 0.05, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  ok(log.shots.length === 1 && log.shots[0].rays.length === 9, 'shotgun fires 9 rays in one shot');
  ok(log.hits.length === 1 && log.hits[0].damage > 12 && log.hits[0].damage <= 108, `one combined hit event (${log.hits[0]?.damage} dmg)`);
  const far = new Dummy(0, -30); const f = mk({ targets: [far], loadout: { primary: 'shotgun', secondary: 'pistol' } });
  let t2 = run(f.m, 0, 0.8, { ...idleIntent, ads: true }, aimAt(1.0)); run(f.m, t2, 0.05, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  const farDmg = f.log.hits[0]?.damage ?? 0; ok(farDmg < (log.hits[0]?.damage ?? 0), `shotgun does less damage at range (${farDmg} vs ${log.hits[0]?.damage})`);
}
// 11. Sniper: headshot one-shot kill, body needs two, bolt cycle between shots
{ const d = new Dummy(0, -60); const { m, log } = mk({ targets: [d], loadout: { primary: 'sniper', secondary: 'pistol' } });
  let t = run(m, 0, 1.5, { ...idleIntent, ads: true }, aimAt(1.6));
  run(m, t, 0.05, { ...idleIntent, ads: true, trigger: true }, aimAt(1.6));
  ok(!d.alive && log.hits[0].damage >= 100, `sniper headshot at 60m one-shots (${log.hits[0]?.damage})`);
  const d2 = new Dummy(0, -60); const g = mk({ targets: [d2], loadout: { primary: 'sniper', secondary: 'pistol' } });
  let t2 = run(g.m, 0, 1.5, { ...idleIntent, ads: true }, aimAt(1.0));
  t2 = run(g.m, t2, 0.05, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0)); ok(d2.alive && d2.health.hp === 18, `sniper body shot leaves 18 HP (${d2.health.hp})`);
  t2 = run(g.m, t2, 0.1, { ...idleIntent, ads: true }, aimAt(1.0)); t2 = run(g.m, t2, 0.1, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0)); ok(d2.alive, 'bolt-action cycle delays the follow-up shot');
  run(g.m, t2, 1.4, { ...idleIntent, ads: true }, aimAt(1.0)); run(g.m, t2 + 1.4, 0.05, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0)); ok(!d2.alive, 'second body shot kills');
}
// 12. Every weapon can fire, hit, and kill a dummy
for (const w of WEAPON_LIST) {
  const d = new Dummy(0, -6); const { m } = mk({ targets: [d], infinite: true, loadout: { primary: w.slot === 1 ? w.id : 'assault_rifle', secondary: w.slot === 2 ? w.id : 'pistol' } });
  if (w.slot === 2) m.switchTo(2, 0);
  let t = run(m, 0, 1.5, { ...idleIntent, ads: true }, aimAt(1.0));
  for (let i = 0; i < 40 && d.alive; i++) { t = run(m, t, 0.15, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0)); t = run(m, t, 0.45, { ...idleIntent, ads: true }, aimAt(1.0)); m.recoil.reset(); }
  ok(!d.alive && m.stats.shotsFired >= 1 && m.stats.kills === 1, `${w.name} can kill a dummy (${m.stats.shotsFired} shots)`);
}
// 13. Health
{ const h = new Health(100); let r = h.takeDamage(30); ok(h.hp === 70 && !r.killed, 'damage reduces hp');
  r = h.takeDamage(500); ok(h.hp === 0 && r.killed && !h.alive && r.dealt === 70, 'overkill clamps at 0 and kills');
  r = h.takeDamage(10); ok(!r.killed && r.dealt === 0, 'dead stays dead (no double kill)'); h.reset(); ok(h.hp === 100 && h.alive, 'reset');
}
// 14. Stats accuracy
{ const d = new Dummy(0, -10); const { m } = mk({ targets: [d] });
  let t = run(m, 0, 0.5, { ...idleIntent, ads: true }, aimAt(1.0)); run(m, t, 0.1, { ...idleIntent, ads: true, trigger: true }, aimAt(1.0));
  ok(m.stats.shotsHit === m.stats.shotsFired && m.stats.damage === 24 * m.stats.shotsFired, 'stats: accuracy and total damage');
  ok(m.weaponStats.assault_rifle.shotsFired === m.stats.shotsFired, 'per-weapon stats tracked');
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
