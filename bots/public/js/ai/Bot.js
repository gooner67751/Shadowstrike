// Singleplayer AI: grid navigation over the arena, sight with reaction time, human-like aim, strafing, cover and hunting.
import { Dummy } from '../combat/Dummy.js';
import { PlayerController, PLAYER } from '../player/PlayerController.js';
import { GRAVITY, THROW_MIN, THROW_MAX } from '../../../shared/projectiles.js';
import { fireRays, resolveShot, damageFor, spreadFor, normalize } from '../../../shared/combat.js';

// Bot skill follows the player's rating: a smooth blend between three anchor points.
const ANCHORS = [
  [600,  { react: 0.65, turn: 3.2, err: 0.12,  dmg: 0.45, fov: 1.3, cover: 0.2,  dodge: 0.15, gadget: 0.1 }],
  [1100, { react: 0.35, turn: 6,   err: 0.065, dmg: 0.75, fov: 1.8, cover: 0.35, dodge: 0.5,  gadget: 0.45 }],
  [1800, { react: 0.18, turn: 11,  err: 0.03,  dmg: 1,    fov: 2.3, cover: 0.5,  dodge: 0.95, gadget: 0.9 }],
];
export function skillFor(rating) {
  const r = Math.min(1800, Math.max(600, rating)), i = r < 1100 ? 0 : 1;
  const [a, x] = ANCHORS[i], [b, y] = ANCHORS[i + 1], t = (r - a) / (b - a);
  return Object.fromEntries(Object.keys(x).map((k) => [k, x[k] + (y[k] - x[k]) * t]));
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const eyeOf = (p, crouch) => [p[0], p[1] + (crouch ? 1.0 : 1.55), p[2]];

export function canSee(world, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
  return l < 0.01 || !world.raycast(a, [d[0] / l, d[1] / l, d[2] / l], l - 0.1);
}

/** Does the line from a to b pass through a smoke cloud? */
export function smoked(zones, a, b) {
  return zones.some((z) => {
    if (z.kind !== 'smoke') return false;
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((z.pos[0] - a[0]) * d[0] + (z.pos[1] - a[1]) * d[1] + (z.pos[2] - a[2]) * d[2]) / l2));
    return Math.hypot(a[0] + d[0] * t - z.pos[0], a[1] + d[1] * t - z.pos[1], a[2] + d[2] * t - z.pos[2]) < z.radius;
  });
}

export class NavGrid {
  constructor(world, half = 27) {
    this.nodes = []; const cells = new Map();
    for (let x = -half + 1; x <= half - 1; x++) for (let z = -half + 1; z <= half - 1; z++) {
      let from = 13;
      for (let i = 0; i < 6 && from > -0.4; i++) {
        const hit = world.raycast([x, from, z], [0, -1, 0], 20); if (!hit) break;
        const y = hit.point[1]; from = Math.min(y, from) - 0.6;
        if (y < -0.1 || world.overlaps([x, y + 0.08, z], 0.3, 1.65)) continue;
        const n = { p: [x, y, z], edges: [] }; this.nodes.push(n);
        const k = x + ',' + z; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(n);
      }
    }
    for (const n of this.nodes) for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      for (const m of cells.get((n.p[0] + dx) + ',' + (n.p[2] + dz)) || []) {
        const dy = m.p[1] - n.p[1];
        if (dy > 1.2 || dy < -7 || (dx && dz && Math.abs(dy) > 0.3)) continue;
        const top = Math.max(n.p[1], m.p[1]) + 0.35;
        if (world.overlaps([n.p[0] + dx / 2, top, n.p[2] + dz / 2], 0.25, 1.2)) continue;
        n.edges.push({ to: m, cost: Math.hypot(dx, dz) + Math.abs(dy) * (dy > 0.6 ? 2 : 0.5) });
      }
    }
  }
  nearest(p) {
    let best = null, bd = Infinity;
    for (const n of this.nodes) { const d = flat(n.p, p) + Math.abs(n.p[1] - p[1]) * 3; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  random(rng = Math.random) { return this.nodes[Math.floor(rng() * this.nodes.length)]; }
  path(from, to) {   // A*
    const a = this.nearest(from), b = this.nearest(to); if (!a || !b) return [];
    const open = [[0, a]], g = new Map([[a, 0]]), came = new Map();
    const push = (e) => { let i = open.push(e) - 1; while (i > 0) { const j = (i - 1) >> 1; if (open[j][0] <= e[0]) break; open[i] = open[j]; i = j; } open[i] = e; };
    const pop = () => {
      const top = open[0], last = open.pop();
      if (open.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[c][0] >= last[0]) break; open[i] = open[c]; i = c; } open[i] = last; }
      return top;
    };
    while (open.length) {
      const n = pop()[1];
      if (n === b) { const out = []; for (let c = b; c !== a; c = came.get(c)) out.unshift(c.p); return out; }
      for (const e of n.edges) {
        const cost = g.get(n) + e.cost;
        if (cost < (g.get(e.to) ?? Infinity)) { g.set(e.to, cost); came.set(e.to, n); push([cost + flat(e.to.p, b.p), e.to]); }
      }
    }
    return [];
  }
}

export class Bot extends Dummy {
  constructor(scene, id, name) {
    super(scene, { x: 0, z: 0, facing: 0 });
    this.id = id; this.name = name; this.respawnDelay = Infinity; this.group.visible = false;
    this.body = null; this.def = null; this.skill = skillFor(1000); this.gear = []; this.armor = 0;
    this.setName(name); this.forget();
  }
  get pos() { return this.body ? this.body.pos : [0, 0, 0]; }
  forget() {
    this.target = null; this.seenFor = 0; this.lastSeen = null; this.route = []; this.think = 0; this.repath = 0;
    this.cool = 0; this.burst = 0; this.reloading = 0; this.mag = this.def?.mag ?? 0; this.blind = 0; this.alert = 0;
    this.gadgetT = 2 + Math.random() * 4; this.heal = 0; this.strafe = 1; this.strafeT = 0; this.stuck = 0; this.errA = 0; this.errB = 0;
  }
  arm(def, gear = []) { this.gear = gear.map((g) => ({ def: g, used: false })); this.main = def; this.def = def; this.mag = def.mag; this.reloading = 0; this.burst = 0; }
  spawnAt(s, world) {
    this.body ||= new PlayerController(world); this.body.world = world;
    this.body.spawn(s.x, s.y, s.z, s.yaw);
    this.reset(); this.forget(); this.group.visible = true; this.group.position.set(s.x, s.y, s.z);
  }
  takeDamage(amount, info = {}) { const r = super.takeDamage(amount, info); if (r.dealt > 0) this.alert = 2; return r; }

  /** ctx: { world, nav, enemies: [{id, alive, pos, crouching, getHitboxes}], active, onShot, onDamage } */
  think_(dt, ctx) {
    const b = this.body, eye = eyeOf(b.pos, b.crouching), foes = ctx.enemies.filter((e) => e.id !== this.id && e.alive);
    const visible = (e) => { const to = eyeOf(e.pos, e.crouching); return canSee(ctx.world, eye, to) && !smoked(ctx.zones?.() || [], eye, to); };
    if (this.heal > 0) { const h = Math.min(this.heal, 15 * dt); this.health.heal(h); this.heal -= h; this._drawLabel(); }
    this.blind -= dt; this.alert -= dt;
    if ((this.think -= dt) <= 0) {
      this.think = 0.12 + Math.random() * 0.08;
      let best = null, bd = Infinity;
      for (const e of this.blind > 0 ? [] : foes) {
        const d = flat(e.pos, b.pos), off = Math.abs(wrap(Math.atan2(b.pos[0] - e.pos[0], b.pos[2] - e.pos[2]) - b.yaw));
        const noticed = off < this.skill.fov / 2 + 0.2 || d < 7 || this.alert > 0 || e === this.target;
        const score = e === this.target ? d * 0.7 : d;
        if (noticed && score < bd && visible(e)) { best = e; bd = score; }
      }
      if (best !== this.target) { this.seenFor = 0; this.errA = (Math.random() - 0.5) * 5; this.errB = (Math.random() - 0.5) * 3; }
      this.target = best;
    }
    const t = this.target?.alive ? this.target : null;
    const knife = this.gear.find((g) => g.def.melee);
    const want_ = knife && t && flat(t.pos, b.pos) < 2.4 ? knife.def : this.main;
    if (want_ !== this.def) { this.def = want_; this.cool = 0.3; this.burst = 0; }
    const def = this.def, melee = !!def.melee;
    if ((this.gadgetT -= dt) <= 0 && ctx.active && !ctx.holdFire) { this.gadgetT = 1.5; if (Math.random() < this.skill.gadget) this.useGadget(ctx, t, eye); }
    const cmd = { forward: 0, right: 0, jump: false, dash: false, crouch: false, speedMult: def.moveMult ?? 1 };
    if (this.reloading > 0 && (this.reloading -= dt) <= 0) this.mag = def.mag;
    this.cool -= dt;
    const hurt = this.health.ratio < this.skill.cover;
    let goal = null;

    if (t) {
      this.seenFor += dt; this.lastSeen = [...t.pos];
      const d = flat(t.pos, b.pos);
      // aim: turn at a limited rate toward the target plus an error that settles the longer it is tracked
      const settle = this.skill.err * (0.35 + Math.max(0, 1 - this.seenFor / 1.5));
      this.errA += (Math.random() - 0.5) * dt * 14 - this.errA * dt * 2;
      this.errB += (Math.random() - 0.5) * dt * 10 - this.errB * dt * 2;
      const wantYaw = Math.atan2(b.pos[0] - t.pos[0], b.pos[2] - t.pos[2]) + this.errA * settle;
      const wantPitch = Math.atan2(t.pos[1] + (t.crouching ? 0.7 : 1.15) - eye[1], Math.max(0.3, d)) + this.errB * settle * 0.6;
      const k = this.skill.turn * dt, dYaw = wrap(wantYaw - b.yaw);
      b.rotate(Math.max(-k, Math.min(k, dYaw)), Math.max(-k, Math.min(k, wantPitch - b.pitch)));
      // movement: hold the weapon's favourite range, strafe, dodge
      const want = melee ? 0.8 : def.pellets > 1 ? 6 : def.ads?.scope ? 26 : 13;
      cmd.forward = d > want + 2 ? 1 : d < want - 3 ? -1 : 0;
      if ((this.strafeT -= dt) <= 0) {
        this.strafeT = 0.4 + Math.random() * 0.9; this.strafe = Math.random() < 0.5 ? -1 : 1;
        cmd.jump = Math.random() < this.skill.dodge * 0.2;
        cmd.dash = Math.random() < this.skill.dodge * (melee ? 0.7 : 0.15);
      }
      cmd.right = melee ? 0 : this.strafe;
      // shooting
      const reach = melee ? (def.range.max ?? 2.2) : def.range.max;
      if (ctx.active && !ctx.holdFire && this.seenFor >= this.skill.react && this.cool <= 0 && this.reloading <= 0 && Math.abs(dYaw) < 0.25 && d <= reach) this.shoot(ctx, eye);
      if ((hurt || this.reloading > 0) && !melee) goal = 'cover';
    } else if (this.lastSeen) goal = this.lastSeen;
    else goal = 'patrol';
    if (!t && this.mag < def.mag && this.reloading <= 0) this.reloading = def.reload.time;

    if (goal) {
      if ((this.repath -= dt) <= 0 || !this.route.length) {
        this.repath = 1 + Math.random();
        let dest = goal;
        if (goal === 'cover') {
          dest = null;
          for (let i = 0; i < 30 && !dest && t; i++) { const n = ctx.nav.random(); if (flat(n.p, b.pos) < 12 && !canSee(ctx.world, eyeOf(t.pos), eyeOf(n.p))) dest = n.p; }
        } else if (goal === 'patrol') {
          if (this.route.length) dest = null;                                   // finish the current leg
          else dest = foes.length && Math.random() < 0.6 ? foes[Math.floor(Math.random() * foes.length)].pos : ctx.nav.random().p;
        }
        if (dest) this.route = ctx.nav.path(b.pos, dest);
      }
      const next = this.route[0];
      if (next) {
        const dir = Math.atan2(b.pos[0] - next[0], b.pos[2] - next[2]);
        if (!t) { const k = this.skill.turn * dt; b.rotate(Math.max(-k, Math.min(k, wrap(dir - b.yaw))), -b.pitch * Math.min(1, dt * 4)); }
        const rel = wrap(dir - b.yaw);   // steer toward the waypoint while still facing the enemy
        cmd.forward = Math.cos(rel); cmd.right = -Math.sin(rel);
        if (next[1] - b.pos[1] > 0.35 && flat(next, b.pos) < 1.3) cmd.jump = true;
        if (flat(next, b.pos) < 0.45 && Math.abs(next[1] - b.pos[1]) < 1) this.route.shift();
      } else if (goal === this.lastSeen) this.lastSeen = null;
    }

    const before = [...b.pos];
    for (let left = dt; left > 1e-6; left -= 1 / 120) b.update(Math.min(left, 1 / 120), cmd);
    if ((cmd.forward || cmd.right) && flat(before, b.pos) < PLAYER.walkSpeed * dt * 0.2) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 0.3) { b.update(1 / 120, { ...cmd, jump: true }); this.strafe *= -1; }
    if (this.stuck > 1.2) { this.route = []; this.lastSeen = null; this.repath = 0; this.stuck = 0; }
  }

  useGadget(ctx, t, eye) {
    const b = this.body;
    for (const g of this.gear) {
      const d = g.def;
      if (d.heal && !g.used && this.health.ratio < 0.6) { g.used = true; this.heal = d.heal.total; return; }
      if (d.grapple && this.lastSeen && !t && this.lastSeen[1] - b.pos[1] > 1.5) {
        const v = [this.lastSeen[0] - eye[0], this.lastSeen[1] + 0.3 - eye[1], this.lastSeen[2] - eye[2]];
        const hit = ctx.grapple(this, eye, normalize(v), d.grapple.range);
        if (hit) { b.startGrapple(hit.point, hit.normal, d.grapple); return; }
      }
      if (d.grenade && !g.used && this.lastSeen) {
        const kind = d.grenade.kind, pos = t ? t.pos : this.lastSeen, dist = flat(pos, b.pos);
        if (dist < (kind === 'smoke' ? 4 : 8) || dist > 28) continue;
        const up = 0.55, speed = Math.sqrt(dist * GRAVITY / Math.sin(2 * up)), power = (speed - THROW_MIN) / (THROW_MAX - THROW_MIN);
        const dx = (pos[0] - b.pos[0]) / dist, dz = (pos[2] - b.pos[2]) / dist;
        if (ctx.world.raycast(eye, [dx * Math.cos(up), Math.sin(up), dz * Math.cos(up)], 4)) continue;   // would bounce back at us
        g.thrown = (g.thrown || 0) + 1; g.used = g.thrown >= 3; ctx.onThrow(this, kind, eye, [dx * Math.cos(up), Math.sin(up), dz * Math.cos(up)], power); return;
      }
    }
  }

  shoot(ctx, eye) {
    const def = this.def, b = this.body;
    const aim = normalize([-Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), -Math.cos(b.yaw) * Math.cos(b.pitch)]);
    const spread = def.melee ? 0 : spreadFor(def, { ads: 0.6, speedRatio: 0.7, onGround: !b.inAir });
    const hits = new Map(), ends = [];
    if (def.bounce) { ctx.onBounce(this, def, eye, normalize(fireRays(def, aim, spread)[0])); this._cycle(def); return; }
    for (const dir of fireRays(def, aim, spread)) {
      const h = resolveShot(ctx.world, ctx.enemies, eye, dir, def.range.max, ctx.enemies.find((e) => e.id === this.id));
      ends.push(h.point);
      if (h.type === 'target') hits.set(h.target, (hits.get(h.target) || 0) + damageFor(def, h.dist, h.zone) * this.skill.dmg);
    }
    ctx.onShot(this, def, eye, ends);
    for (const [target, amount] of hits) ctx.onDamage(this, target, amount);
    this._cycle(def);
  }

  _cycle(def) {
    const fire = def.fire;
    if (fire.mode === 'burst') { if (this.burst <= 0) this.burst = fire.burstCount; this.burst--; this.cool = this.burst > 0 ? 60 / fire.burstRpm : 60 / fire.rpm; }
    else this.cool = 60 / fire.rpm * (fire.mode === 'semi' ? 1.2 + Math.random() * 0.5 : 1);
    if (Number.isFinite(def.mag) && !def.melee && --this.mag <= 0) this.reloading = def.reload.time;
  }

  update(dt, now, ctx) {
    if (ctx && this.body && this.alive && this.group.visible) {
      if (ctx.active) this.think_(dt, ctx);
      const p = this.body.pos; this.group.position.set(p[0], p[1], p[2]); this.group.rotation.y = this.body.yaw + Math.PI;
      if (this.body.crouching !== this.crouch) this.setCrouch(this.body.crouching);
    }
    super.update(dt, now);
  }
}
