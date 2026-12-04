// Ramps: you can climb them from the low end, but you can never get under or inside them from the back or the sides.
import { buildArenaForCompare } from './_cmp.mjs';
import { PlayerController } from '../public/js/player/PlayerController.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const world = await buildArenaForCompare();
const surf = (r, a) => r.y0 + r.rise * Math.max(0, Math.min(1, (r.sign > 0 ? a - r.low : r.low - a) / r.len));
const axisPos = (r, p) => [r.axis === 0 ? p.pos[0] : p.pos[2], r.axis === 0 ? p.pos[2] : p.pos[0]];
const at = (r, a, c) => (r.axis === 0 ? [a, c] : [c, a]);

world.ramps.forEach((r, i) => {
  const cc = (r.cMin + r.cMax) / 2, hi = r.sign > 0 ? r.aMax : r.aMin, lo = r.sign > 0 ? r.aMin : r.aMax;
  // 1. climb from the low end
  { const p = new PlayerController(world); const [x, z] = at(r, lo - r.sign * 1, cc); p.spawn(x, 0.05, z, 0);
    const wa = r.sign, wx = r.axis === 0 ? wa : 0, wz = r.axis === 0 ? 0 : wa; p.yaw = Math.atan2(-wx, -wz);
    for (let k = 0; k < 40; k++) p.update(0.016, {});
    let maxY = 0; for (let k = 0; k < 900; k++) { p.update(0.016, { forward: 1, right: 0 }); maxY = Math.max(maxY, p.pos[1]); }
    ok(maxY > r.rise - 0.25, `ramp ${i}: can be climbed from the low end (reached y=${maxY.toFixed(2)} of ${r.rise})`); }
  // 2. cannot get under it from behind or the sides
  const tries = [];
  for (const off of [-1.5, 0, 1.5]) tries.push({ n: `back ${off}`, a: hi + r.sign * 6, c: cc + off, w: [-r.sign, 0] });
  for (const sd of [-1, 1]) for (const along of [0.25, 0.5, 0.75]) tries.push({ n: `side ${sd}@${along}`, a: r.aMin + (r.aMax - r.aMin) * along, c: (sd < 0 ? r.cMin : r.cMax) + sd * 6, w: [0, -sd] });
  for (const t of tries) {
    const [x, z] = at(r, t.a, t.c);
    if (Math.abs(x) > 17 || Math.abs(z) > 17 || world.overlaps([x, 0.05, z], 0.3, 1.7)) { ok(true, 'start spot is outside / inside another building: skipped'); continue; }
    const p = new PlayerController(world); p.spawn(x, 0.05, z, 0);
    for (let k = 0; k < 40; k++) p.update(0.016, {});
    const [wA, wC] = t.w; const wx = r.axis === 0 ? wA : wC, wz = r.axis === 0 ? wC : wA; p.yaw = Math.atan2(-wx, -wz);
    let under = 0;
    for (let k = 0; k < 700; k++) {
      p.update(0.016, { forward: 1, right: 0 });
      const [a, c] = axisPos(r, p);
      if (a > r.aMin && a < r.aMax && c > r.cMin && c < r.cMax && p.pos[1] < surf(r, a) - 0.15) under = Math.max(under, surf(r, a) - p.pos[1]);
    }
    ok(under === 0, `ramp ${i}: ${t.n} - cannot get under the slope (depth ${under.toFixed(2)})`);
  }
});
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
