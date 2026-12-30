// Grenade simulation (pure: no DOM / Three.js). The SAME code runs on the server (online matches) and in the
// browser (offline practice modes). It moves thrown grenades (gravity, bouncing off walls / floor), detonates them
// and works out who is affected. What actually happens to a player (damage, knockback, blinding) is handed to the
// caller through `hooks`, so each host applies it with its own rules.

export const GRENADES = {
  frag:       { name: 'Frag Grenade',       fuse: 2.4, radius: 9,   rays: 1200, perRay: 4.5, maxDamage: 320, selfMult: 0.5, color: 0x5a7d3a },
  shockwave:  { name: 'Shockwave Grenade',  fuse: 1.6, radius: 18,  shove: 10, speed: 32, color: 0x4cc9f0 },       // the vortex, reversed
  vortex:     { name: 'Vortex Grenade',     fuse: 1.8, radius: 18,  pull: 10, speed: 32, color: 0x9b5de5 },
  smoke:      { name: 'Smoke Grenade',      fuse: 1.2, radius: 4.5, duration: 9, color: 0x9aa3b2 },
  flash:      { name: 'Flash Grenade',      fuse: 1.3, radius: 30,  maxBlind: 3.5, color: 0xf2f2f2 },
  incendiary: { name: 'Incendiary Grenade', fuse: 3.0, radius: 3.2, duration: 6, dps: 9, tick: 1 / 3, burn: 4, onImpact: true, color: 0xff7a1a },   // standing in the fire sets you alight: you keep burning for `burn` s after leaving it
};

import { rayHitbox, playerHitboxes } from './combat.js';

export const GRAVITY = 18;
export const THROW_SPEED = 16;                  // the old fixed throw (about 40% power)
export const THROW_MIN = 1.2, THROW_MAX = 36;   // power 0 barely leaves your hand (about 1 m), power 1 goes far
export const THROW_CHARGE = 1.2;                // seconds of holding the button to reach full power
export const throwSpeed = (power) => THROW_MIN + (THROW_MAX - THROW_MIN) * Math.min(1, Math.max(0, power));
const R = 0.12;           // grenade radius
const REST = 0.45;        // bounciness

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class GrenadeSystem {
  /**
   * @param {object} o
   * @param {object} o.world       CollisionWorld (raycast)
   * @param {()=>Array} o.getTargets  [{id, pos:[x,y,z] feet, alive, dir:[x,y,z] view direction}]
   * @param {object} o.hooks       damage(targetId, amount, ownerId, kind), impulse(targetId, [vx,vy,vz]),
   *                               flash(targetId, seconds), boom({kind, pos, radius, duration, ownerId})
   */
  constructor({ world, getTargets, hooks = {} }) {
    this.world = world; this.getTargets = getTargets; this.hooks = hooks;
    this.projs = []; this.zones = []; this.bullets = []; this.burning = new Map(); this.nextId = 1; this.time = 0;
  }

  /** Throw a grenade from `origin` along unit vector `dir`. Returns its id. */
  throw(ownerId, kind, origin, dir, power = 0.4) {
    const def = GRENADES[kind], pw = Number.isFinite(power) ? power : 0.4, sp = throwSpeed(pw);
    if (!def) return null;
    const id = this.nextId++;
    this.projs.push({
      id, kind, ownerId, age: 0, resting: false, bounced: false,
      pos: [origin[0] + dir[0] * 0.5, origin[1] + dir[1] * 0.5 - 0.1, origin[2] + dir[2] * 0.5],
      vel: [dir[0] * sp, dir[1] * sp + 1.5 + 2 * Math.min(1, Math.max(0, pw)), dir[2] * sp],
    });
    return id;
  }

  /** Fire a bouncing bullet (the Ricochet). `b` = { speed, bounces, life, damage, headMult }. Returns its id. */
  shoot(ownerId, origin, dir, b) {
    const id = this.nextId++;
    this.bullets.push({ id, ownerId, age: 0, bounces: 0, max: b.bounces, life: b.life, damage: b.damage, headMult: b.headMult || 1,
      pos: [origin[0] + dir[0] * 0.4, origin[1] + dir[1] * 0.4, origin[2] + dir[2] * 0.4], vel: [dir[0] * b.speed, dir[1] * b.speed, dir[2] * b.speed] });
    return id;
  }

  _bullets(h) {
    for (const p of [...this.bullets]) {
      p.age += h;
      if (p.age >= p.life) { this._kill(p); continue; }
      const sp = len(p.vel), dir = [p.vel[0] / sp, p.vel[1] / sp, p.vel[2] / sp], dist = sp * h;
      const wall = this.world.raycast(p.pos, dir, dist);
      const wallT = wall && wall.dist <= dist ? wall.dist : Infinity;
      const floorT = dir[1] < 0 && p.pos[1] + dir[1] * dist < 0.05 ? Math.max(0, (p.pos[1] - 0.05) / -dir[1]) : Infinity;
      // players first: a bullet that has not bounced yet cannot hit its owner
      let best = Math.min(wallT, floorT), who = null, zone = null;
      for (const t of this.getTargets()) {
        if (!t.alive || (t.id === p.ownerId && p.bounces === 0)) continue;
        for (const b of playerHitboxes(t.pos[0], t.pos[1], t.pos[2], !!t.crouch, t.yaw ?? (t.dir ? Math.atan2(t.dir[0], t.dir[2]) : 0))) {
          const x = rayHitbox(p.pos, dir, b, Math.min(dist, best));
          if (x >= 0 && x < best) { best = x; who = t; zone = b.zone; }
        }
      }
      if (who) {
        this.hooks.damage?.(who.id, Math.max(1, Math.round(p.damage * (zone === 'head' ? p.headMult : 1))), p.ownerId, 'bounce');
        this._kill(p); continue;
      }
      if (best === Infinity) { for (let a = 0; a < 3; a++) p.pos[a] += p.vel[a] * h; this._confine(p); continue; }
      // bounce: reflect the velocity about the surface normal
      const n = wallT <= floorT ? wall.normal : [0, 1, 0];
      for (let a = 0; a < 3; a++) p.pos[a] += dir[a] * Math.max(0, best - 0.02);
      const vn = p.vel[0] * n[0] + p.vel[1] * n[1] + p.vel[2] * n[2];
      for (let a = 0; a < 3; a++) p.vel[a] -= 2 * vn * n[a];
      for (let a = 0; a < 3; a++) p.pos[a] += n[a] * 0.03;
      if (++p.bounces > p.max) this._kill(p);                        // 4 bounces, then it is gone
    }
  }
  /** Keep a bullet inside the arena: the outer walls and the ceiling reflect it, so it never flies off into the void. */
  _confine(p) {
    const b = this.world.bounds; if (!b) { if (p.pos[1] > 80 || Math.abs(p.pos[0]) > 200 || Math.abs(p.pos[2]) > 200) this._kill(p); return; }
    const lim = [b.half - 0.05, b.ceil - 0.05, b.half - 0.05];
    for (const a of [0, 1, 2]) {
      if (p.pos[a] > lim[a]) { p.pos[a] = lim[a]; p.vel[a] = -Math.abs(p.vel[a]); }
      else if (a !== 1 && p.pos[a] < -lim[a]) { p.pos[a] = -lim[a]; p.vel[a] = Math.abs(p.vel[a]); }
    }
  }
  _kill(p) { const i = this.bullets.indexOf(p); if (i >= 0) this.bullets.splice(i, 1); }

  update(dt, now = this.time + dt) {
    this.time = now;
    let left = dt;
    while (left > 1e-6) { const h = Math.min(left, 1 / 60); this._step(h); this._bullets(h); left -= h; }
    this._zones(dt);
  }

  _step(h) {
    for (const p of [...this.projs]) {
      p.age += h;
      const def = GRENADES[p.kind];
      if (!p.resting) {
        p.vel[1] -= GRAVITY * h;
        const step = [p.vel[0] * h, p.vel[1] * h, p.vel[2] * h];
        const dist = len(step);
        if (dist > 1e-9) {
          const dir = [step[0] / dist, step[1] / dist, step[2] / dist];
          const hit = this.world.raycast(p.pos, dir, dist + R);
          if (hit && hit.dist <= dist + R) {
            const n = hit.normal;
            const vn = p.vel[0] * n[0] + p.vel[1] * n[1] + p.vel[2] * n[2];
            if (vn < 0) for (let a = 0; a < 3; a++) p.vel[a] -= (1 + REST) * vn * n[a];
            for (let a = 0; a < 3; a++) p.vel[a] *= 0.85;
            const back = Math.max(0, hit.dist - R - 0.01);
            for (let a = 0; a < 3; a++) p.pos[a] += dir[a] * back;
            p.bounced = true;
            if (def.onImpact) { this._detonate(p); continue; }
          } else for (let a = 0; a < 3; a++) p.pos[a] += step[a];
        }
        if (p.pos[1] < R) {                              // the floor
          p.pos[1] = R;
          if (p.vel[1] < 0) p.vel[1] = -p.vel[1] * REST;
          p.vel[0] *= 0.7; p.vel[2] *= 0.7;
          p.bounced = true;
          if (def.onImpact) { this._detonate(p); continue; }
          if (Math.abs(p.vel[1]) < 1.2) { p.vel[1] = 0; p.resting = true; }
        }
      } else { p.vel[0] *= 0.9; p.vel[2] *= 0.9; p.pos[0] += p.vel[0] * h; p.pos[2] += p.vel[2] * h; }
      if (p.age >= def.fuse) this._detonate(p);
    }
  }

  _detonate(p) {
    const i = this.projs.indexOf(p); if (i < 0) return;
    this.projs.splice(i, 1);
    const def = GRENADES[p.kind];
    const pos = [p.pos[0], p.pos[1], p.pos[2]];
    const base = { kind: p.kind, pos, radius: def.radius, duration: def.duration || 0, ownerId: p.ownerId };
    this.hooks.boom?.(base);
    const targets = this.getTargets();
    if (p.kind === 'frag') {
      // Ray burst: `rays` rays leave the blast point in an even sphere pattern. Every ray that reaches a player
      // (before a wall stops it, within the radius) adds `perRay` damage, so the closer you stand, the more of the
      // sphere you fill and the more damage you take.
      const dirs = this._sphere(def.rays, p.id);
      for (const t of targets) {
        if (!t.alive) continue;
        const boxes = playerHitboxes(t.pos[0], t.pos[1], t.pos[2], !!t.crouch, t.yaw ?? (t.dir ? Math.atan2(t.dir[0], t.dir[2]) : 0));
        const near = Math.hypot(t.pos[0] - pos[0], t.pos[1] + 0.9 - pos[1], t.pos[2] - pos[2]);
        if (near > def.radius + 1.2) continue;
        let hits = 0;
        for (const d of dirs) {
          let tHit = Infinity;
          for (const b of boxes) { const x = rayHitbox(pos, d, b, def.radius); if (x >= 0 && x < tHit) tHit = x; }
          if (tHit === Infinity) continue;
          const w = this.world.raycast(pos, d, tHit);
          if (w && w.dist < tHit - 0.02) continue;                          // a wall is in the way
          hits++;
        }
        if (!hits) continue;
        let dmg = Math.min(def.maxDamage, hits * def.perRay);
        if (t.id === p.ownerId) dmg *= def.selfMult;
        this.hooks.damage?.(t.id, Math.max(1, Math.round(dmg)), p.ownerId, p.kind);
      }
    } else if (p.kind === 'shockwave') {
      // The vortex, reversed: everyone in range (and in line of sight) is shoved `shove` metres straight away from the grenade.
      const g = [pos[0], pos[1] + 0.9, pos[2]];
      for (const t of targets) {
        if (!t.alive) continue;
        const c = [t.pos[0], t.pos[1] + 1.0, t.pos[2]];
        if (len(sub(c, g)) > def.radius || !this._clear(pos, c)) continue;
        this.hooks.push?.(t.id, g, def.shove, def.speed);
      }
    } else if (p.kind === 'vortex') {
      // Reversed shockwave: everyone in range (and in line of sight) is reeled toward the grenade. The host works out
      // where they end up: within `pull` metres they arrive ON the grenade, farther away they only travel `pull` metres.
      const g = [pos[0], pos[1] + 0.9, pos[2]];
      for (const t of targets) {
        if (!t.alive) continue;
        const c = [t.pos[0], t.pos[1] + 1.0, t.pos[2]], d = len(sub(g, c));
        if (d > def.radius || !this._clear(pos, c)) continue;
        this.hooks.pull?.(t.id, g, def.pull, def.speed);
      }
    } else if (p.kind === 'flash') {
      for (const t of targets) {
        if (!t.alive) continue;
        const eye = [t.pos[0], t.pos[1] + 1.6, t.pos[2]], v = sub(pos, eye), d = len(v);
        if (d > def.radius || d < 1e-6 || !this._clear(pos, eye)) continue;
        const look = t.dir || [0, 0, -1];
        const facing = (v[0] * look[0] + v[1] * look[1] + v[2] * look[2]) / d;      // 1 = staring at it
        if (facing < -0.1) continue;                                                 // looking away: unharmed
        const k = clamp((facing + 0.1) / 1.1, 0, 1) * (1 - 0.6 * d / def.radius);
        this.hooks.flash?.(t.id, +(0.6 + (def.maxBlind - 0.6) * k).toFixed(2));
      }
    } else if (p.kind === 'smoke') {
      this.zones.push({ kind: 'smoke', pos, radius: def.radius, until: this.time + def.duration, ownerId: p.ownerId });
    } else if (p.kind === 'incendiary') {
      this.zones.push({ kind: 'fire', pos, radius: def.radius, until: this.time + def.duration, next: this.time + def.tick, ownerId: p.ownerId });
    }
  }

  _zones(dt) {
    const def = GRENADES.incendiary;
    for (const z of [...this.zones]) {
      if (this.time >= z.until) { this.zones.splice(this.zones.indexOf(z), 1); continue; }
      if (z.kind !== 'fire') continue;
      for (const t of this.getTargets()) {                       // standing in the fire (re)lights you
        if (!t.alive) continue;
        if (Math.hypot(t.pos[0] - z.pos[0], t.pos[2] - z.pos[2]) <= z.radius && Math.abs(t.pos[1] - z.pos[1]) < 1.8) {
          const b = this.burning.get(t.id);
          if (b) { b.until = this.time + def.burn; b.ownerId = z.ownerId; }
          else this.burning.set(t.id, { until: this.time + def.burn, next: this.time + def.tick, ownerId: z.ownerId });
        }
      }
    }
    // damage over time: every `tick` s while burning, which carries on for `burn` s after leaving the fire
    if (this.burning.size) {
      const alive = new Set(this.getTargets().filter((t) => t.alive).map((t) => t.id));
      for (const [id, b] of [...this.burning]) {
        if (!alive.has(id)) { this.burning.delete(id); continue; }
        while (this.time >= b.next && b.next <= b.until + def.tick) { b.next += def.tick; this.hooks.damage?.(id, Math.round(def.dps * def.tick), b.ownerId, 'incendiary'); }
        if (this.time >= b.until && this.time >= b.next - def.tick) this.burning.delete(id);
      }
    }
  }

  /** `n` evenly spread unit vectors (Fibonacci sphere), turned by a per-grenade angle so the pattern isn't always the same. */
  _sphere(n, seed) {
    const out = [], ga = Math.PI * (3 - Math.sqrt(5)), rot = (seed * 2.399) % (Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), th = i * ga + rot;
      out.push([Math.cos(th) * r, y, Math.sin(th) * r]);
    }
    return out;
  }

  /** True if no wall lies between two points (used for line-of-sight to blast victims). */
  _clear(a, b) {
    const v = sub(b, a), d = len(v);
    if (d < 1e-6) return true;
    const hit = this.world.raycast(a, [v[0] / d, v[1] / d, v[2] / d], d);
    return !hit || hit.dist >= d - 0.3;
  }

  /** Snapshot of live grenades (for rendering / network). */
  list() {
    return [...this.projs.map((p) => ({ id: p.id, k: p.kind, x: p.pos[0], y: p.pos[1], z: p.pos[2] })),
      ...this.bullets.map((p) => ({ id: 'b' + p.id, k: 'bullet', x: p.pos[0], y: p.pos[1], z: p.pos[2], vx: +p.vel[0].toFixed(1), vy: +p.vel[1].toFixed(1), vz: +p.vel[2].toFixed(1) }))];
  }
  clear() { this.projs.length = 0; this.zones.length = 0; this.bullets.length = 0; this.burning.clear(); }
}
