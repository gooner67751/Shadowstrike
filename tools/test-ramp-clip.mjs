// Sprinting (even with huge frame steps) into a ramp from any side never leaves the player inside it.
import { loadArena } from '../server/world.js';
const { world } = loadArena();
let pass = 0, fail = 0, worst = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const H = 1.8, HW = 0.3;
for (const [ri, r] of world.ramps.entries()) {
  for (const stepLen of [0.17, 0.35, 0.7, 1.2]) {
    for (const off of [-0.8, 0, 0.8]) {
      let bad = 0, n = 0;
      const mid = (r.cMin + r.cMax) / 2 + off * (r.cMax - r.cMin) / 2 * 0.9;
      const start = r.sign > 0 ? r.aMin - 2.5 : r.aMax + 2.5;
      const pos = r.axis === 0 ? [start, 0.001, mid] : [mid, 0.001, start];
      let grounded = true;
      for (let i = 0; i < 120; i++) {
        const d = [0, -0.3, 0]; d[r.axis === 0 ? 0 : 2] = r.sign * stepLen;
        const res = world.moveBox(pos, HW, H, d, { grounded, vy: -0.3 });
        grounded = res.onGround;
        const a = r.axis === 0 ? pos[0] : pos[2];
        if (a > r.aMin + 0.05 && a < r.aMax - 0.05 || false) {
          const t = (r.sign > 0 ? a - r.low : r.low - a) / r.len;
          const surface = r.y0 + r.rise * t; n++;
          if (pos[1] < surface - 0.05) { bad++; worst = Math.max(worst, surface - pos[1]); }
        }
      }
      ok(bad === 0, `ramp ${ri} step ${stepLen} lane ${off}: ${bad}/${n} frames below the surface`);
    }
  }
}
console.log(`${pass} passed, ${fail} failed (worst sink ${worst.toFixed(2)} m)`); process.exit(fail ? 1 : 0);
