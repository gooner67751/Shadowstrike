// Sandbox damage tracker (pure): DPS over a short window, peak DPS, time-to-kill and last hit.
export class SandboxStats {
  constructor(window = 3) { this.window = window; this.reset(); }
  reset() { this.events = []; this.peak = 0; this.lastTtk = null; this.bestTtk = null; this.engaged = new Map(); this.lastHit = null; this.kills = 0; }

  record(target, damage, killed, head, now) {
    this.events.push({ t: now, dmg: damage });
    if (!this.engaged.has(target) || now - this.engaged.get(target).last > 4) this.engaged.set(target, { first: now, last: now });
    const e = this.engaged.get(target); e.last = now;
    this.lastHit = { damage, head, killed };
    if (killed) {
      this.kills++;
      this.lastTtk = now - e.first;
      this.bestTtk = this.bestTtk == null ? this.lastTtk : Math.min(this.bestTtk, this.lastTtk);
      this.engaged.delete(target);
    }
    this.peak = Math.max(this.peak, this.dps(now));
  }

  /** Damage dealt in the last `window` seconds divided by how long you've actually been shooting (min 0.5 s). */
  dps(now) {
    this.events = this.events.filter((e) => now - e.t <= this.window);
    if (!this.events.length) return 0;
    const span = Math.max(0.5, Math.min(this.window, now - this.events[0].t));
    return this.events.reduce((s, e) => s + e.dmg, 0) / span;
  }
}
