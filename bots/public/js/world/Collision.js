// CollisionWorld: pure data + math (no Three.js, no DOM).
// Static axis-aligned boxes. Used for player movement now and, from M7, for
// server-side wall-checked hit detection (hitscan raycasts).

const EPS = 1e-4;

export class CollisionWorld {
  constructor() {
    /** @type {{min:number[], max:number[], tag:string}[]} */
    this.boxes = [];
    /** @type {{x0:number,x1:number,z0:number,z1:number,axis:number,sign:number,low:number,len:number,y0:number,rise:number}[]} */
    this.ramps = [];
    /** Playing-area limits { half, ceil } (the arena): nobody (and no bullet) may be outside them. null = no limit. */
    this.bounds = null;
  }

  /**
   * Walkable ramp (a smooth sloped surface, no steps).
   * lowX/lowZ = center of the LOW end. dir = '+x' | '-x' | '+z' | '-z' (direction it rises).
   */
  addRamp(lowX, lowZ, dir, length, width, y0, rise) {
    const axis = dir[1] === 'x' ? 0 : 2;
    const sign = dir[0] === '+' ? 1 : -1;
    const lowC = axis === 0 ? lowX : lowZ;     // coordinate of low end along the rise axis
    const cross = axis === 0 ? lowZ : lowX;    // center on the other axis
    const aMin = sign > 0 ? lowC : lowC - length, aMax = sign > 0 ? lowC + length : lowC;
    const cMin = cross - width / 2, cMax = cross + width / 2;
    const r = { axis, sign, low: lowC, len: length, y0, rise, aMin, aMax, cMin, cMax };
    this.ramps.push(r);

    return r;
  }

  /**
   * Highest ramp surface under a player standing at (x,z) with half width `halfW`,
   * or -Infinity if not over any ramp. Samples the center and the leading/trailing
   * edge along the slope, and extends 0.5m past the high end (where the ramp meets a
   * platform), so the seam between ramp and platform is perfectly smooth.
   */
  rampHeightAt(x, z, halfW = 0) {
    let best = -Infinity;
    for (const r of this.ramps) {
      const a0 = r.axis === 0 ? x : z, c = r.axis === 0 ? z : x;
      if (c < r.cMin - halfW || c > r.cMax + halfW) continue;
      const lo = r.sign > 0 ? r.aMin : r.aMin - 0.5;
      const hi = r.sign > 0 ? r.aMax + 0.5 : r.aMax;
      if (a0 < lo || a0 > hi) continue;
      // the height directly under the middle of the body, so feet touch the drawn slope (no hovering)
      const t = Math.max(0, Math.min(1, (r.sign > 0 ? a0 - r.low : r.low - a0) / r.len));
      best = Math.max(best, r.y0 + r.rise * t);
    }
    return best;
  }

  /** Is a body inside the solid wedge of a ramp? Exactly the drawn shape; up to 0.35 m is walked up. */
  inRamp(pos, halfW, height) {
    return this.ramps.some((r) => {
      const a = pos[r.axis], c = pos[2 - r.axis];
      if (c + halfW <= r.cMin + EPS || c - halfW >= r.cMax - EPS || a + halfW <= r.aMin + EPS || a - halfW >= r.aMax - EPS) return false;
      const t = Math.max(0, Math.min(1, (r.sign > 0 ? a - r.low : r.low - a) / r.len));
      return pos[1] < r.y0 + r.rise * t - 0.35 && pos[1] + height > r.y0;
    });
  }

  addBox(min, max, tag = 'solid') {
    this.boxes.push({ min: [...min], max: [...max], tag });
  }

  /** Convenience: box from center-x/z, base-y, and size. */
  addBoxCentered(cx, baseY, cz, w, h, d, tag = 'solid') {
    this.addBox([cx - w / 2, baseY, cz - d / 2], [cx + w / 2, baseY + h, cz + d / 2], tag);
  }

  /**
   * Does a vertical box (feet-center position, half width, height) overlap any solid?
   */
  overlaps(pos, halfW, height) {
    if (this.inRamp(pos, halfW, height)) return true;
    const minX = pos[0] - halfW, maxX = pos[0] + halfW;
    const minY = pos[1], maxY = pos[1] + height;
    const minZ = pos[2] - halfW, maxZ = pos[2] + halfW;
    for (const b of this.boxes) {
      if (
        maxX > b.min[0] + EPS && minX < b.max[0] - EPS &&
        maxY > b.min[1] + EPS && minY < b.max[1] - EPS &&
        maxZ > b.min[2] + EPS && minZ < b.max[2] - EPS
      ) return true;
    }
    return false;
  }

  /**
   * Move a player-sized box by `delta`, resolving collisions axis by axis.
   * Mutates `pos` (feet-center). Returns { onGround, hitX, hitY, hitZ, stepDy }.
   * - Small ledges (<= stepHeight) are stepped over instantly; stepDy reports the
   *   height gained so the camera can smooth it out.
   * - Ramps are followed exactly (snapped to the surface) so slopes are perfectly smooth.
   */
  moveBox(pos, halfW, height, delta, opts = {}) {
    const stepHeight = opts.stepHeight ?? 0.3;
    const wasGrounded = opts.grounded ?? false;
    const vy = opts.vy ?? delta[1];
    const result = { onGround: false, hitX: false, hitY: false, hitZ: false, stepDy: 0 };

    for (const axis of [0, 2]) {
      const d = delta[axis];
      if (d === 0) continue;
      const before = [pos[0], pos[1], pos[2]];
      pos[axis] += d;
      let blocked = this._resolveAxis(pos, halfW, height, axis, d);
      // the side or back of a ramp is a plain wall: stay put, and never "step up" it
      if (this.inRamp(pos, halfW, height) && !this.inRamp(before, halfW, height)) { pos[axis] = before[axis]; if (axis === 0) result.hitX = true; else result.hitZ = true; continue; }
      if (!blocked) continue;

      // Blocked. Try to step over a low ledge (only when standing on something).
      let stepped = false;
      if (wasGrounded && stepHeight > 0) {
        const t = [before[0], before[1] + stepHeight, before[2]];
        if (!this.overlaps(t, halfW, height)) {
          t[axis] += d;
          if (!this.overlaps(t, halfW, height) && !this.inRamp([t[0], before[1], t[2]], halfW, height)) {
            // Clear above the ledge: move there, then drop onto the ledge top.
            pos[0] = t[0]; pos[1] = t[1]; pos[2] = t[2];
            pos[1] -= stepHeight;
            this._resolveAxis(pos, halfW, height, 1, -1);
            if (pos[1] < before[1]) pos[1] = before[1];
            result.stepDy += pos[1] - before[1];
            stepped = true;
          }
        }
      }
      if (!stepped) {
        // Keep the blocked (flush-against-wall) position; just report the hit.
        if (axis === 0) result.hitX = true; else result.hitZ = true;
      }
    }

    // Vertical
    const dy = delta[1];
    if (dy !== 0) {
      pos[1] += dy;
      if (this._resolveAxis(pos, halfW, height, 1, dy)) {
        result.hitY = true;
        if (dy < 0) result.onGround = true;
      }
    }

    // Ramps: glue to the slope when moving up/along it, or walking down it.
    if (this.ramps.length) {
      const s = this.rampHeightAt(pos[0], pos[2], halfW);
      if (s > -Infinity) {
        const rise = s - pos[1];
        // (never snap down into the platform we just stepped onto at the top of a ramp)
        if (vy <= 0 && !this.overlaps([pos[0], s, pos[2]], halfW, height) && ((rise >= -0.02 && rise <= 0.36 - Math.min(0, dy)) || (wasGrounded && rise < 0 && rise >= -0.35))) {
          pos[1] = s;
          result.onGround = true;
          result.hitY = true;
        }
      }
    }
    return result;
  }

  /** Push pos out of any box along one axis. Returns true if any push happened. */
  _resolveAxis(pos, halfW, height, axis, d) {
    let hit = false;
    for (let iter = 0; iter < 4; iter++) {
      let pushed = false;
      for (const b of this.boxes) {
        const minX = pos[0] - halfW, maxX = pos[0] + halfW;
        const minY = pos[1], maxY = pos[1] + height;
        const minZ = pos[2] - halfW, maxZ = pos[2] + halfW;
        if (
          maxX > b.min[0] + EPS && minX < b.max[0] - EPS &&
          maxY > b.min[1] + EPS && minY < b.max[1] - EPS &&
          maxZ > b.min[2] + EPS && minZ < b.max[2] - EPS
        ) {
          if (axis === 1) {
            pos[1] = d > 0 ? b.min[1] - height : b.max[1];
          } else if (d > 0) {
            pos[axis] = b.min[axis] - halfW;
          } else {
            pos[axis] = b.max[axis] + halfW;
          }
          pushed = hit = true;
        }
      }
      if (!pushed) break;
    }
    return hit;
  }

  /**
   * Ray vs all boxes (slab method). `dir` must be normalized.
   * Returns { dist, point, normal, box } or null.
   */
  raycast(origin, dir, maxDist = Infinity) {
    let best = null;
    for (const b of this.boxes) {
      if (b.tag === 'ramp-skirt') continue;       // movement-only blockers around ramps: bullets must hit the real wedge below, not these
      let tmin = 0, tmax = maxDist;
      let nAxis = -1, nSign = 0;
      let miss = false;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(dir[a]) < 1e-9) {
          if (origin[a] < b.min[a] || origin[a] > b.max[a]) { miss = true; break; }
          continue;
        }
        const inv = 1 / dir[a];
        let t1 = (b.min[a] - origin[a]) * inv;
        let t2 = (b.max[a] - origin[a]) * inv;
        let sign = -1;
        if (t1 > t2) { [t1, t2] = [t2, t1]; sign = 1; }
        if (t1 > tmin) { tmin = t1; nAxis = a; nSign = sign; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { miss = true; break; }
      }
      if (miss) continue;
      if (best === null || tmin < best.dist) {
        const normal = [0, 0, 0];
        if (nAxis >= 0) normal[nAxis] = nSign;
        best = {
          dist: tmin,
          point: [origin[0] + dir[0] * tmin, origin[1] + dir[1] * tmin, origin[2] + dir[2] * tmin],
          normal,
          box: b,
        };
      }
    }
    // Ramps are exact wedges: the sloped top, the two triangular sides and the tall back face. Nothing else is solid to a ray.
    for (const r of this.ramps) {
      const ax = r.axis, cx = ax === 0 ? 2 : 0, k = r.rise / r.len;
      const surf = (a) => r.y0 + k * r.sign * (a - r.low);                 // slope height above a
      const faces = [
        { plane: ax, at: r.sign > 0 ? r.aMax : r.aMin, n: r.sign },          // tall back face
        { plane: cx, at: r.cMin, n: -1 }, { plane: cx, at: r.cMax, n: 1 },   // sides
      ];
      for (const f of faces) {
        if (Math.abs(dir[f.plane]) < 1e-9) continue;
        const s = (f.at - origin[f.plane]) / dir[f.plane];
        if (s < 0 || s > maxDist || (best && s >= best.dist)) continue;
        if (dir[f.plane] * f.n > 0) continue;                                 // only from outside
        const a = origin[ax] + dir[ax] * s, c = origin[cx] + dir[cx] * s, y = origin[1] + dir[1] * s;
        if (a < r.aMin - 1e-6 || a > r.aMax + 1e-6 || c < r.cMin - 1e-6 || c > r.cMax + 1e-6 || y < r.y0 - 1e-6 || y > surf(Math.max(r.aMin, Math.min(r.aMax, a))) + 1e-6) continue;
        const normal = [0, 0, 0]; normal[f.plane] = f.n;
        best = { dist: s, point: [origin[0] + dir[0] * s, y, origin[2] + dir[2] * s], normal, box: null };
      }
    }
    // Ramps: the sloped top surface (double-sided so shots can't slip in from underneath).
    for (const r of this.ramps) {
      const k = r.rise / r.len;                         // slope
      const ax = r.axis, cx = ax === 0 ? 2 : 0;
      const denom = dir[1] - k * r.sign * dir[ax];
      if (Math.abs(denom) < 1e-9) continue;
      const s = (r.y0 + k * r.sign * (origin[ax] - r.low) - origin[1]) / denom;
      if (s < 0 || s > maxDist || (best && s >= best.dist)) continue;
      const a = origin[ax] + dir[ax] * s, c = origin[cx] + dir[cx] * s;
      if (a < r.aMin || a > r.aMax || c < r.cMin || c > r.cMax) continue;
      const n = [0, 1, 0];
      n[ax] = -k * r.sign;
      const nl = Math.hypot(n[0], n[1], n[2]);
      let nn = [n[0] / nl, n[1] / nl, n[2] / nl];
      if (nn[0] * dir[0] + nn[1] * dir[1] + nn[2] * dir[2] > 0) nn = [-nn[0], -nn[1], -nn[2]];
      best = { dist: s, point: [origin[0] + dir[0] * s, origin[1] + dir[1] * s, origin[2] + dir[2] * s], normal: nn, box: null };
    }
    return best;
  }
}

/** How big the map should be for a number of players: 6 is normal size, clamped so ramps stay climbable. */
export const sizeFor = (players) => Math.max(0.73, Math.min(1.72, 1 + (players - 6) * (players < 6 ? 0.07 : 0.18)));   // 2 players: tight, 10: huge (under 0.73 the ramps get too steep)

/** Stretch a map's floor plan. Heights stay the same, so every jump still works. */
export function scaleMap(map, s) {
  const xz = (v) => [v[0] * s, v[1], v[2] * s];
  return {
    boxes: map.boxes.map((b) => ({ ...b, min: xz(b.min), max: xz(b.max) })),
    ramps: map.ramps.map((r) => ({ ...r, low: r.low * s, len: r.len * s, aMin: r.aMin * s, aMax: r.aMax * s, cMin: r.cMin * s, cMax: r.cMax * s })),
    dmSpawns: map.dmSpawns.map((p) => ({ ...p, x: p.x * s, z: p.z * s })),
  };
}
