// WeaponManager: owns a player's four equipment slots and turns input intents into combat.
// No Three.js and no DOM: it talks to the outside world through plain data (`aim`, `intent`,
// `playerState`) and `hooks`, so it runs identically in tests and (from M7) on the server.

import { WeaponState } from '../../../shared/weaponState.js';
import { getWeapon, DEFAULT_LOADOUT } from '../../../shared/weapons.js';
import { fireRays, resolveShot, damageFor } from '../../../shared/combat.js';
import { Recoil } from './Recoil.js';

const lerp = (a, b, t) => a + (b - a) * t;

function blankStats() {
  return { shotsFired: 0, shotsHit: 0, damage: 0, headDamage: 0, bodyDamage: 0, headshots: 0, bodyshots: 0, kills: 0 };
}

export class WeaponManager {
  /**
   * @param {object} o
   * @param {object} o.world      CollisionWorld (walls)
   * @param {Array}  o.targets    damageable things: { alive, getHitboxes(), takeDamage(amount, info) }
   * @param {object} [o.hooks]    onShot, onHit, onEmpty, onReloadStart, onReloadDone, onShell, onSwitch
   * @param {object} [o.owner]    the shooter (never hit by their own bullets)
   * @param {boolean} [o.infiniteReserve]  sandbox: reload without limits
   */
  constructor({ world, targets, hooks = {}, rng = Math.random, owner = null, infiniteReserve = false }) {
    this.world = world;
    this.targets = targets;
    this.hooks = hooks;
    this.rng = rng;
    this.owner = owner;
    this.infiniteReserve = infiniteReserve;

    this.slots = { 1: null, 2: null, 3: null, 4: null };
    this.slot = 1;
    this.lastSlot = 2;
    this.recoil = new Recoil();
    this.bloom = 0;
    this.adsT = 0;
    this.stats = blankStats();
    this.weaponStats = {};
  }

  get current() { return this.slots[this.slot]; }

  setLoadout(loadout = DEFAULT_LOADOUT, now = 0) {
    const mk = (id) => (id ? new WeaponState(getWeapon(id), { infiniteReserve: this.infiniteReserve }) : null);
    this.slots[1] = mk(loadout.primary);
    this.slots[2] = mk(loadout.secondary);
    // Utilities (slots 3/4) can be chosen in the loadout screen, but their gameplay isn't built yet, so the
    // slots stay empty in a match instead of pretending.
    this.slots[3] = null;
    this.slots[4] = null;
    this.slot = this.slots[1] ? 1 : 2;
    this.lastSlot = this.slot === 1 ? 2 : 1;
    this.bloom = 0; this.adsT = 0; this.recoil.reset();
    this.current?.equip(now);
    this.hooks.onSwitch?.(this.current?.def ?? null, this.slot, true);
  }

  /** Replace one slot's weapon (sandbox weapon changes, gun game upgrades). */
  setWeapon(slot, id, now = 0) {
    this.slots[slot] = id ? new WeaponState(getWeapon(id), { infiniteReserve: this.infiniteReserve }) : null;
    if (slot === this.slot) {
      this.adsT = 0; this.bloom = 0;
      this.current?.equip(now);
      this.hooks.onSwitch?.(this.current?.def ?? null, this.slot, true);
    }
  }

  refillAll() { for (const s of Object.values(this.slots)) s?.refill(); }

  switchTo(slot, now) {
    if (slot === this.slot || !this.slots[slot]) return false;
    this.current?.cancelReload();
    this.lastSlot = this.slot;
    this.slot = slot;
    this.adsT = 0;
    this.bloom = 0;
    this.current.equip(now);
    this.hooks.onSwitch?.(this.current.def, slot, false);
    return true;
  }

  /** Slot after/before the current one that actually holds something. */
  _cycle(dir) {
    for (let i = 1; i <= 4; i++) {
      const s = ((this.slot - 1 + dir * i + 8) % 4) + 1;
      if (this.slots[s]) return s;
    }
    return this.slot;
  }

  /** Current total spread cone (degrees). */
  spreadDeg(ps = {}) {
    const ws = this.current;
    if (!ws) return 0;
    const sp = ws.def.spread;
    const ads = this.adsT;
    let deg = lerp(sp.hip, sp.ads, ads) + this.bloom * (1 - 0.6 * ads);
    deg += sp.move * Math.min(1.2, ps.speedRatio || 0) * (1 - 0.7 * ads);
    if (ps.onGround === false) deg += sp.air * (1 - 0.5 * ads);
    if (ps.crouching) deg *= 0.7;
    return deg;
  }

  /**
   * Advance one frame.
   * @param {number} dt
   * @param {number} now  monotonic seconds
   * @param {{trigger:boolean, ads:boolean, reload:boolean, slot:number, swap:boolean, wheel:number}} intent
   * @param {{origin:number[], dir:number[]}} aim  camera position and forward direction (includes recoil)
   * @param {{speedRatio:number, onGround:boolean, crouching:boolean, sprinting:boolean, dead:boolean}} ps
   */
  update(dt, now, intent, aim, ps = {}) {
    // --- switching ---
    let want = intent.slot || 0;
    if (intent.swap) want = this.lastSlot;
    if (intent.wheel) want = this._cycle(intent.wheel > 0 ? 1 : -1);
    if (want && !ps.dead) this.switchTo(want, now);

    const ws = this.current;
    if (!ws) return;

    // --- timers ---
    for (const ev of ws.update(now)) {
      if (ev === 'reload_done') this.hooks.onReloadDone?.(ws.def);
      else if (ev === 'shell') this.hooks.onShell?.(ws.def);
    }

    // --- reload ---
    if (intent.reload && !ps.dead && ws.startReload(now)) this._reloadStarted(ws);

    // --- aim down sights ---
    const canAds = ws.canAds && !ps.sprinting && !ps.dead;
    const target = intent.ads && canAds ? 1 : 0;
    const step = dt / Math.max(0.01, ws.def.ads.time);
    this.adsT = target > this.adsT ? Math.min(target, this.adsT + step) : Math.max(target, this.adsT - step);

    // --- shooting ---
    const pf = ws.pollFire(now, !!intent.trigger && !ps.dead);
    if (pf.dry) {
      this.hooks.onEmpty?.(ws.def);
      if (ws.startReload(now)) this._reloadStarted(ws);
    }
    for (const t of pf.shots) this._fire(ws, t, aim, ps);
    if (pf.shots.length && ws.mag === 0 && ws.startReload(now)) this._reloadStarted(ws);

    // --- decay ---
    this.bloom = Math.max(0, this.bloom - ws.def.spread.recover * dt);
    this.recoil.update(dt, ws.def);
  }

  _reloadStarted(ws) {
    this.adsT = 0;
    this.hooks.onReloadStart?.(ws.def, ws);
  }

  _statsFor(id) { return this.weaponStats[id] || (this.weaponStats[id] = blankStats()); }

  _fire(ws, t, aim, ps) {
    const def = ws.def;
    const spread = this.spreadDeg(ps);
    const dirs = fireRays(def, aim.dir, spread, this.rng);
    const rays = [];
    const perTarget = new Map();
    let anyHit = false;

    for (const dir of dirs) {
      const hit = resolveShot(this.world, this.targets, aim.origin, dir, def.range.max, this.owner);
      rays.push({ dir, hit });
      if (hit.type === 'target') {
        anyHit = true;
        const dmg = damageFor(def, hit.dist, hit.zone);
        let a = perTarget.get(hit.target);
        if (!a) perTarget.set(hit.target, (a = { damage: 0, head: 0, body: 0, point: hit.point, dist: hit.dist }));
        a.damage += dmg;
        if (hit.zone === 'head') a.head++; else a.body++;
        a.point = hit.point;
      }
    }

    // Stats
    const st = this.stats, ws2 = this._statsFor(def.id);
    for (const s of [st, ws2]) { s.shotsFired++; if (anyHit) s.shotsHit++; }

    // Apply damage (one combined hit per target per shot, so a shotgun blast shows one number)
    const results = [];
    for (const [target, a] of perTarget) {
      const res = target.takeDamage(a.damage, { head: a.head > 0, source: this.owner, point: a.point, weapon: def.id, now: t });
      for (const s of [st, ws2]) {
        const dealt = res.dealt ?? a.damage;   // damage actually applied (no overkill), so head + body = total
        s.damage += dealt;
        if (a.head > 0) { s.headshots++; s.headDamage += dealt; } else { s.bodyshots++; s.bodyDamage += dealt; }
        if (res.killed) s.kills++;
      }
      results.push({ target, damage: a.damage, head: a.head > 0, killed: !!res.killed, hp: res.hp, max: res.max, point: a.point, dist: a.dist });
    }

    // Recoil & bloom for the *next* shot (this shot already used the current aim)
    this.recoil.kick(def, this.adsT, this.rng);
    this.bloom = Math.min(def.spread.max, this.bloom + def.spread.perShot);

    this.hooks.onShot?.({ def, origin: aim.origin, rays, time: t, adsT: this.adsT, spread });
    for (const r of results) this.hooks.onHit?.(r);
  }

  /** Snapshot for the HUD. */
  getHudState(now) {
    const ws = this.current;
    return {
      slot: this.slot,
      weapon: ws?.def ?? null,
      mag: ws?.mag ?? 0,
      reserve: ws?.reserve ?? 0,
      infinite: this.infiniteReserve,
      state: ws?.state ?? 'idle',
      reloadProgress: ws ? ws.reloadProgress(now) : -1,
      adsT: this.adsT,
      slots: [1, 2, 3, 4].map((n) => ({ slot: n, name: this.slots[n]?.def.name ?? null, active: n === this.slot })),
    };
  }

  resetStats() { this.stats = blankStats(); this.weaponStats = {}; }
}
