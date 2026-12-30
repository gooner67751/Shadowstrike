// Combat math shared by client and server: damage falloff, spread cones, hitscan resolution.
// No DOM, no Three.js. Vectors are plain [x, y, z] arrays.

const DEG = Math.PI / 180;

export function falloffMult(def, dist) {
  const r = def.range;
  if (dist <= r.falloffStart) return 1;
  if (dist >= r.falloffEnd) return r.minMult;
  return 1 - (1 - r.minMult) * ((dist - r.falloffStart) / (r.falloffEnd - r.falloffStart));
}

/** Damage of ONE bullet/pellet at `dist` hitting `zone` ('head' | 'body'). */
export function damageFor(def, dist, zone) {
  const raw = def.damage * falloffMult(def, dist) * (zone === 'head' ? def.headMult : 1);
  return Number.isFinite(raw) ? Math.min(400, Math.max(1, Math.round(raw))) : 0;
}

/** Ray vs AABB. Returns entry distance t >= 0, or -1 if no hit within maxT. */
export function rayAABB(o, d, min, max, maxT = Infinity) {
  let tmin = 0, tmax = maxT;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return -1;
      continue;
    }
    const inv = 1 / d[a];
    let t1 = (min[a] - o[a]) * inv, t2 = (max[a] - o[a]) * inv;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

/** Hit zones matching the player model piece by piece (see Dummy.js), turned with the player (yaw).
 *  min/max are relative to the feet; crouching squashes the model vertically (x1.15/1.75). */
export function playerHitboxes(x, y, z, crouch = false, yaw = 0) {
  const s = crouch ? 1.15 / 1.75 : 1, at = [x, y, z];
  const part = (zone, cx, cy, w, h, d) => ({ zone, at, yaw, min: [cx - w / 2, (cy - h / 2) * s, -d / 2], max: [cx + w / 2, (cy + h / 2) * s, d / 2] });
  return [
    part('body', 0, 0.4, 0.45, 0.8, 0.26),                                          // legs
    part('body', 0, 1.1, 0.58, 0.62, 0.3),                                          // torso
    part('body', 0.37, 1.12, 0.12, 0.56, 0.16), part('body', -0.37, 1.12, 0.12, 0.56, 0.16),   // arms
    { zone: 'head', at, yaw, ball: { y: 1.6 * s, r: 0.15, sy: s } },                // round head
  ];
}

/** Distance along a ray to a hit zone, or -1. */
export function rayHitbox(o, d, hb, maxT = Infinity) {
  if (!hb.at) return rayAABB(o, d, hb.min, hb.max, maxT);   // plain world-space box
  const c = Math.cos(hb.yaw), n = Math.sin(hb.yaw), x = o[0] - hb.at[0], z = o[2] - hb.at[2];
  const p = [x * c - z * n, o[1] - hb.at[1], x * n + z * c], v = [d[0] * c - d[2] * n, d[1], d[0] * n + d[2] * c];
  if (!hb.ball) return rayAABB(p, v, hb.min, hb.max, maxT);
  const { y, r, sy } = hb.ball, q = [p[0], (p[1] - y) / sy, p[2]], w = [v[0], v[1] / sy, v[2]];
  const a = w[0] ** 2 + w[1] ** 2 + w[2] ** 2, b = q[0] * w[0] + q[1] * w[1] + q[2] * w[2], k = q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - r * r;
  if (k <= 0) return 0;
  const disc = b * b - a * k; if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= maxT ? t : -1;
}

export function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Random direction inside a cone of `deg` degrees (full angle from the axis) around `dir`. Uniform over the disc. */
export function coneDirection(dir, deg, rng = Math.random) {
  if (deg <= 0) return dir;
  const ang = Math.sqrt(rng()) * deg * DEG;
  const az = rng() * Math.PI * 2;
  // Orthonormal basis (u, v) perpendicular to dir
  const ref = Math.abs(dir[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  let u = [dir[1] * ref[2] - dir[2] * ref[1], dir[2] * ref[0] - dir[0] * ref[2], dir[0] * ref[1] - dir[1] * ref[0]];
  u = normalize(u);
  const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
  const s = Math.sin(ang), c = Math.cos(ang), cu = Math.cos(az) * s, cv = Math.sin(az) * s;
  return normalize([dir[0] * c + u[0] * cu + v[0] * cv, dir[1] * c + u[1] * cu + v[1] * cv, dir[2] * c + u[2] * cu + v[2] * cv]);
}

/** Fixed pellet layout (golden-angle sunflower), unit disc coordinates. Same every shot, on client and server. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export function pelletOffsets(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = n === 1 ? 0 : Math.sqrt((i + 0.5) / n), a = i * GOLDEN;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** Share of each weapon's original spread that is still applied: a small, fair amount of randomness. */
export const SPREAD_SCALE = 0.55;

/** Random cone half-angle (degrees) for the current state. Same formula on client (crosshair) and server (real shots). */
export function spreadFor(def, { ads = 0, bloom = 0, speedRatio = 0, onGround = true, crouching = false } = {}) {
  const sp = def.spread; if (!sp) return 0;
  let deg = sp.hip + (sp.ads - sp.hip) * ads + bloom * (1 - 0.6 * ads);
  deg += sp.move * Math.min(1.2, speedRatio) * (1 - 0.7 * ads);
  if (!onGround) deg += sp.air * (1 - 0.5 * ads);
  if (crouching) deg *= 0.7;
  return deg * SPREAD_SCALE;
}

/**
 * Directions for every bullet of one shot. A small random cone (spreadDeg) offsets the aim; a multi-pellet weapon then
 * fires its fixed pattern (def.pelletSpread degrees wide) around that offset aim. With spreadDeg = 0 it is exact.
 */
export function fireRays(def, aimDir, spreadDeg = 0, rng = Math.random) {
  const d = spreadDeg > 0 ? coneDirection(normalize(aimDir), spreadDeg, rng) : normalize(aimDir);
  if (!(def.pellets > 1)) return [d];
  const spread = (def.pelletSpread ?? 3.2) * DEG;
  const ref = Math.abs(d[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize([d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]]);
  const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  return pelletOffsets(def.pellets).map(([x, y]) => {
    const ang = Math.hypot(x, y) * spread, k = ang === 0 ? 0 : Math.sin(ang) / Math.hypot(x, y), c = Math.cos(ang);
    return normalize([d[0] * c + (u[0] * x + v[0] * y) * k, d[1] * c + (u[1] * x + v[1] * y) * k, d[2] * c + (u[2] * x + v[2] * y) * k]);
  });
}

/**
 * Resolve one hitscan ray against the static world and a list of targets.
 * targets: [{ alive:boolean, getHitboxes(): [{zone, min:[x,y,z], max:[x,y,z]}] }]
 * Walls are tested first, so nothing behind a solid surface can be hit.
 * Returns { type:'none'|'world'|'target', dist, point, normal, target?, zone? }.
 */
export function resolveShot(world, targets, origin, dir, maxDist, ignore = null) {
  let best = { type: 'none', dist: maxDist };
  const wh = world.raycast(origin, dir, maxDist);
  if (wh) best = { type: 'world', dist: wh.dist, normal: wh.normal };
  for (const t of targets) {
    if (!t.alive || t === ignore) continue;
    for (const hb of t.getHitboxes()) {
      const d = rayHitbox(origin, dir, hb, best.dist);
      if (d >= 0 && d < best.dist) best = { type: 'target', dist: d, target: t, zone: hb.zone, normal: [-dir[0], -dir[1], -dir[2]] };
    }
  }
  best.point = [origin[0] + dir[0] * best.dist, origin[1] + dir[1] * best.dist, origin[2] + dir[2] * best.dist];
  return best;
}

/**
 * Where a grappling hook latches on: the first thing along the ray, which can be a wall, the floor, a player
 * (their hitboxes) or a thrown grenade (a small sphere). `grenades` = [{x,y,z}]. Returns {point, normal, dist, kind} or null.
 */
export function grappleHit(world, targets, grenades, origin, dir, range, ignore = null) {
  const r = resolveShot(world, targets, origin, dir, range, ignore);
  let best = r.type === 'none' ? null : { point: r.point, normal: r.normal || [-dir[0], -dir[1], -dir[2]], dist: r.dist, kind: r.type };
  for (const g of grenades || []) {
    const lx = g.x - origin[0], ly = g.y - origin[1], lz = g.z - origin[2];
    const t = lx * dir[0] + ly * dir[1] + lz * dir[2];
    if (t < 0 || t > (best ? best.dist : range)) continue;
    const d2 = lx * lx + ly * ly + lz * lz - t * t;
    if (d2 > 0.35 * 0.35) continue;
    best = { point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t], normal: [-dir[0], -dir[1], -dir[2]], dist: t, kind: 'grenade' };
  }
  return best;
}
