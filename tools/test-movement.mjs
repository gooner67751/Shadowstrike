// Server movement validation: real PlayerController runs must always be accepted; cheats must be rejected.
import { buildArenaForCompare } from './_cmp.mjs';
import { PlayerController } from '../public/js/player/PlayerController.js';
import { MoveValidator } from '../shared/movement.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const world = await buildArenaForCompare();

// Replay a scripted PlayerController run, sending its position to the validator at ~30 Hz with network jitter.
function replay(start, yaw, script, { jitter = true, seed = 7 } = {}) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const p = new PlayerController(world); p.spawn(start[0], start[1], start[2], yaw);
  const v = new MoveValidator(world); v.reset(p.pos);
  let t = 0, last = 0, rejected = []; let nextSend = 0.033;
  for (const seg of script) {
    for (let k = 0; k < Math.round(seg.t / 0.016); k++) {
      if (seg.yaw !== undefined) p.yaw = seg.yaw;
      p.update(0.016, { forward: seg.f ?? 0, right: seg.r ?? 0, sprint: !!seg.sprint, crouch: !!seg.crouch, jump: !!seg.jump && k % 40 === 0, speedMult: 1 });
      t += 0.016;
      if (t >= nextSend) {
        const arrive = t + (jitter ? rnd() * 0.06 : 0);
        const r = v.check(p.pos, Math.max(0, arrive - last), p.crouching); last = arrive;
        if (!r.ok) { rejected.push(`${r.reason}@${t.toFixed(2)} y=${p.pos[1].toFixed(2)}`); v.pos = [...p.pos]; }
        nextSend += 0.033;
      }
    }
  }
  return rejected;
}
const yawFor = (wx, wz) => Math.atan2(-wx, -wz);

// legit play
ok(replay([0, 0.1, 16], 0, [{ t: 4, f: 1, sprint: true }]).length === 0, 'sprinting in a straight line is accepted');
ok(replay([0, 0.1, 16], 0, [{ t: 6, f: 1, jump: true, sprint: true }]).length === 0, 'bunny-hopping / jumping while sprinting is accepted');
ok(replay([0, 0.1, 16], 0, [{ t: 2, f: 1, sprint: true }, { t: 1.5, f: 1, crouch: true }, { t: 2, f: 1, sprint: true }]).length === 0, 'sprint -> crouch -> sprint is accepted');
ok(replay([0, 0.1, 16], 0, [{ t: 3, f: 1, r: 1, yaw: 0.7 }, { t: 3, f: 1, r: -1, yaw: 2.2 }, { t: 3, f: -1, yaw: 4 }]).length === 0, 'strafing and turning is accepted');
// climb every ramp, then run off the top and fall
world.ramps.forEach((r, i) => {
  const cc = (r.cMin + r.cMax) / 2, lo = r.sign > 0 ? r.aMin : r.aMax;
  const a = lo - r.sign * 1; const [x, z] = r.axis === 0 ? [a, cc] : [cc, a];
  const [wx, wz] = r.axis === 0 ? [r.sign, 0] : [0, r.sign];
  const rej = replay([x, 0.1, z], yawFor(wx, wz), [{ t: 2.5, yaw: yawFor(wx, wz) }, { t: 7, f: 1, sprint: true, yaw: yawFor(wx, wz) }, { t: 3, f: 1, jump: true, yaw: yawFor(wx, wz) }]);
  ok(rej.length === 0, `ramp ${i}: climbing, running off and falling is accepted (${rej.slice(0, 3).join(' ')})`);
});
// random walks all over the arena
{ let bad = 0; for (let n = 0; n < 30; n++) { let sx = (n * 37 % 30) - 15, sz = (n * 53 % 30) - 15; for (let g = 0; g < 40 && world.overlaps([sx, 0.1, sz], 0.5, 1.8); g++) { sx += 1.7; if (sx > 16) sx = -16; } const script = [];
    for (let k = 0; k < 8; k++) script.push({ t: 1.2, f: 1, sprint: k % 2 === 0, jump: k % 3 === 0, yaw: n + k * 1.3, crouch: k === 5 });
    const rj = replay([sx, 0.1, sz], 0, script, { seed: n + 1 }); if (rj.length) console.log(n, sx, sz, rj.slice(0,3).join(" ")); bad += rj.length; }
  ok(bad === 0, `30 random runs around the arena: 0 false rejections (${bad})`); }

// cheats
const V = () => { const v = new MoveValidator(world); v.reset([0, 0.1, 16]); return v; };
{ const v = V(); ok(!v.check([0, 0.1, -6], 0.033, false).ok, 'teleport rejected'); }
{ const v = V(); let acc = 0; for (let i = 0; i < 60; i++) if (!v.check([0, 0.1, 16 - 0.5 * (i + 1) * 1], 0.033, false).ok) acc++; ok(acc > 40, 'speed hack (30 m/s) mostly rejected'); }
{ const v = V(); let bad = 0, z = 57; for (let i = 0; i < 200; i++) { const r = v.check([0, 0.1, z - 0.3], 0.033, true); if (r.ok) z -= 0.3; else bad++; } ok(bad > 120, 'running at full speed while claiming to crouch is rejected'); }
{ const v = new MoveValidator(world); v.reset([0, 0.1, -12.0]); const wall = world.boxes.find((b) => b.min[2] < -50 && b.max[2] > -51 && b.max[1] > 5 && b.tag === 'solid' && b.max[0] - b.min[0] > 100) || null;
  // outer wall at z=-60.5..-59.5: walk into it
  const v2 = new MoveValidator(world); v2.reset([0, 0.1, -16.6]); let res = v2.check([0, 0.1, -17.8], 0.1, false); ok(!res.ok && res.reason === 'wall', 'walking into the arena wall is rejected'); }
{ const v = new MoveValidator(world); v.reset([0, 0.1, -16.6]); const res = v.check([0, 0.1, -21], 0.1, false); ok(!res.ok, 'tunnelling through the outer wall is rejected'); }
{ const v = V(); const r = v.check([0, -0.6, 16], 0.033, false); ok(!r.ok, 'sinking into the floor is rejected'); }
{ const v = V(); let rej = 0; for (let i = 0; i < 40; i++) { const r = v.check([0, 0.1 + 0.2 * (i + 1), 16], 0.033, false); if (!r.ok) rej++; } ok(rej > 20, 'flying straight up is rejected'); }
{ const v = V(); let t = 0, rej = 0; for (let i = 0; i < 60; i++) { t += 0.033; const y = 0.1 + Math.max(0, 8 * Math.min(t, 0.33) - 12 * Math.min(t, 0.33) ** 2) + 1.2; const r = v.check([0, y, 16], 0.033, false); if (!r.ok) rej++; } ok(rej > 20, 'hovering at jump height is rejected (a jump must come back down)'); }
{ const v = V(); const first = v.check([0, 0.1, 15.7], 0.033, false); ok(first.ok, 'a normal step is accepted'); }
{ // under a ramp from the back: inside the (now solid) back wall
  const r = world.ramps[0]; const hi = r.sign > 0 ? r.aMax : r.aMin; const [x, z] = r.axis === 0 ? [hi + r.sign * 0.3, 0] : [0, hi + r.sign * 0.3];
  const v = new MoveValidator(world); v.reset(r.axis === 0 ? [hi + r.sign * 1.5, 0, 0] : [0, 0, hi + r.sign * 1.5]); const res = v.check([x, 0, z], 0.1, false); ok(!res.ok && res.reason === 'wall', 'moving into the back of a ramp is rejected'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
