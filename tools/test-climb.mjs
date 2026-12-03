// Every obstacle in the arena should be something a player can get ONTO (jump 1.33 m, ramps), not just a bullet shield.
import { buildArenaForCompare } from './_cmp.mjs';
const world = await buildArenaForCompare();
const JUMP = 1.3, GAP = 0.8;
const S = []; // surfaces {x0,x1,z0,z1,top,name}
for (const b of world.boxes) {
  if (b.tag === 'ramp-skirt') continue;
  const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
  if (b.max[1] <= 0.05 && w > 100) { S.push({ x0: b.min[0], x1: b.max[0], z0: b.min[2], z1: b.max[2], top: 0, ground: true }); continue; }
  if (w > 100 || d > 100) continue;                                 // perimeter walls
  S.push({ x0: b.min[0], x1: b.max[0], z0: b.min[2], z1: b.max[2], top: b.max[1], tiny: w < 1.0 && d < 1.0 });
}
const ramps = [];
for (const r of world.ramps) {
  const hiA = r.sign > 0 ? r.aMax : r.aMin, loA = r.sign > 0 ? r.aMin : r.aMax;
  const strip = (a, h) => { const a0 = Math.min(a, a - r.sign * 0.3) - (r.sign > 0 ? 0 : 0.5), a1 = Math.max(a, a - r.sign * 0.3) + (r.sign > 0 ? 0.5 : 0); return r.axis === 0 ? { x0: Math.min(a - 0.4, a + 0.4), x1: Math.max(a - 0.4, a + 0.4), z0: r.cMin, z1: r.cMax, top: h } : { x0: r.cMin, x1: r.cMax, z0: Math.min(a - 0.4, a + 0.4), z1: Math.max(a - 0.4, a + 0.4), top: h }; };
  ramps.push([strip(loA, r.y0), strip(hiA, r.y0 + r.rise)]);
}
const touch = (a, b) => a.x0 < b.x1 + GAP && a.x1 > b.x0 - GAP && a.z0 < b.z1 + GAP && a.z1 > b.z0 - GAP;
const reach = new Set(S.map((s, i) => (s.ground ? i : -1)).filter((i) => i >= 0));
// ramp endpoints are virtual surfaces joined to each other
const V = ramps.flatMap(([lo, hi], k) => [{ ...lo, vr: k, end: 0 }, { ...hi, vr: k, end: 1 }]);
const all = [...S, ...V]; const seen = new Set([...reach]); const q = [...reach];
while (q.length) {
  const a = all[q.pop()];
  for (let j = 0; j < all.length; j++) {
    if (seen.has(j)) continue; const b = all[j];
    let ok = false;
    if (a.vr !== undefined && b.vr === a.vr) ok = true;                  // walk up/down the ramp
    else if (touch(a, b) && b.top - a.top <= JUMP) ok = true;           // step / jump up or drop down
    if (ok) { seen.add(j); q.push(j); }
  }
}
const bad = S.map((s, i) => [s, i]).filter(([s, i]) => !seen.has(i) && !s.tiny);
// anything that is a tall pillar under a deck etc. is reported
let fail = bad.length;
for (const [s] of bad) console.log(`NOT climbable: x ${s.x0.toFixed(1)}..${s.x1.toFixed(1)}  z ${s.z0.toFixed(1)}..${s.z1.toFixed(1)}  top ${s.top.toFixed(1)}`);
console.log(`${S.length - bad.length}/${S.length} surfaces can be stood on; ${bad.length} cannot`);
process.exit(fail ? 1 : 0);
