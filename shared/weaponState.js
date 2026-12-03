// WeaponState: the ammo / fire-rate / reload state machine for ONE weapon instance.
// Pure logic driven by an external clock (`now`, seconds). No DOM, no Three.js, no timers,
// so the exact same code can run on the client (prediction/feedback) and the server (authority).

export class WeaponState {
  constructor(def, opts = {}) {
    this.def = def;
    this.infiniteReserve = !!opts.infiniteReserve;
    this.mag = def.mag;
    this.reserve = def.reserve;
    this.state = 'idle';        // 'idle' | 'equipping' | 'reloading'
    this.stateEnd = 0;          // when equipping ends
    this.nextFire = 0;          // earliest time the next shot/burst may start
    this.burstLeft = 0;
    this.burstNext = 0;
    this.prevTrigger = false;
    // reload bookkeeping
    this.reloadStart = 0;
    this.reloadEnd = 0;         // mag: completion time; shell: time the reload finishes after the last shell
    this.shellNext = 0;
    this.shellsDone = false;
    this.lastShotAt = -Infinity;
  }

  get fireInterval() { return 60 / this.def.fire.rpm; }
  get isReloading() { return this.state === 'reloading'; }
  get isEquipping() { return this.state === 'equipping'; }
  get canAds() { return this.state === 'idle'; }

  equip(now) {
    this.state = 'equipping';
    this.stateEnd = now + this.def.equipTime;
    this.burstLeft = 0;
    this.prevTrigger = true; // a held trigger must be released before firing again
  }

  refill() {
    this.mag = this.def.mag;
    this.reserve = this.def.reserve;
    if (this.state === 'reloading') this.state = 'idle';
  }

  cancelReload() {
    if (this.state === 'reloading') this.state = 'idle';
  }

  /** @returns {boolean} true if a reload started */
  startReload(now) {
    if (this.state !== 'idle') return false;
    if (this.mag >= this.def.mag) return false;
    if (this.reserve <= 0 && !this.infiniteReserve) return false;
    const r = this.def.reload;
    this.state = 'reloading';
    this.burstLeft = 0;
    this.reloadStart = now;
    if (r.type === 'shell') {
      this.shellNext = now + r.startTime;
      this.shellsDone = false;
      this.reloadEnd = Infinity;
    } else {
      const dur = this.mag === 0 && r.emptyTime ? r.emptyTime : r.time;
      this.reloadEnd = now + dur;
    }
    return true;
  }

  /** 0..1 progress of the current reload, or -1 if not reloading. */
  reloadProgress(now) {
    if (this.state !== 'reloading') return -1;
    const r = this.def.reload;
    if (r.type === 'mag') return Math.min(1, (now - this.reloadStart) / (this.reloadEnd - this.reloadStart));
    const missing = Math.max(1, this.def.mag - this.mag);
    const total = r.startTime + missing * r.shellTime + r.endTime;
    return Math.min(0.999, (now - this.reloadStart) / total);
  }

  /** Advance timers (equip finish, reload completion). Returns events: 'reload_done' | 'shell' */
  update(now) {
    const events = [];
    if (this.state === 'equipping' && now >= this.stateEnd) this.state = 'idle';
    if (this.state === 'reloading') {
      const r = this.def.reload;
      if (r.type === 'mag') {
        if (now >= this.reloadEnd) {
          const need = this.def.mag - this.mag;
          const take = this.infiniteReserve ? need : Math.min(need, this.reserve);
          this.mag += take;
          if (!this.infiniteReserve) this.reserve -= take;
          this.state = 'idle';
          events.push('reload_done');
        }
      } else {
        while (!this.shellsDone && now >= this.shellNext) {
          this.mag++;
          if (!this.infiniteReserve) this.reserve--;
          events.push('shell');
          if (this.mag >= this.def.mag || (this.reserve <= 0 && !this.infiniteReserve)) {
            this.shellsDone = true;
            this.reloadEnd = this.shellNext + r.endTime;
          } else {
            this.shellNext += r.shellTime;
          }
        }
        if (this.shellsDone && now >= this.reloadEnd) {
          this.state = 'idle';
          events.push('reload_done');
        }
      }
    }
    return events;
  }

  /**
   * Feed the trigger state. Returns { shots: number[] (fire timestamps), dry: boolean }.
   * `dry` is true when the trigger was pressed with an empty magazine.
   * Frame-rate independent: at low FPS several shots can be returned in one call.
   */
  pollFire(now, trigger) {
    const out = { shots: [], dry: false };
    const pressed = trigger && !this.prevTrigger;
    this.prevTrigger = trigger;
    const def = this.def;

    // Shell reloads can be interrupted by firing.
    if (this.state === 'reloading' && def.reload.type === 'shell' && this.mag > 0 && pressed) this.cancelReload();
    if (this.state !== 'idle') return out;

    const interval = this.fireInterval;
    let pressUsed = false;
    for (let guard = 0; guard < 8; guard++) {
      if (this.mag <= 0) {
        this.burstLeft = 0;
        if (pressed && !pressUsed && out.shots.length === 0) out.dry = true;
        break;
      }
      // Burst continuation
      if (this.burstLeft > 0) {
        if (now < this.burstNext) break;
        out.shots.push(this.burstNext);
        if (!def.melee && !def.grapple) this.mag--;
        this.lastShotAt = this.burstNext;
        this.burstLeft--;
        this.burstNext += 60 / def.fire.burstRpm;
        if (this.mag <= 0) this.burstLeft = 0;
        continue;
      }
      if (now < this.nextFire) break;
      // auto and burst weapons repeat while the trigger is held; semi-auto needs a fresh press per shot
      const want = def.fire.mode === 'semi' ? (pressed && !pressUsed) : trigger;
      if (!want) break;
      pressUsed = true;
      // Keep cadence exact while the trigger is held; otherwise start now.
      const t = (this.nextFire > 0 && now - this.nextFire < interval && trigger) ? this.nextFire : now;
      out.shots.push(t);
      if (!def.melee && !def.grapple) this.mag--;
      this.lastShotAt = t;
      this.nextFire = t + interval;
      if (def.fire.mode === 'burst' && this.mag > 0) {
        this.burstLeft = def.fire.burstCount - 1;
        this.burstNext = t + 60 / def.fire.burstRpm;
      }
    }
    return out;
  }
}
