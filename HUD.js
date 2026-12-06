// HUD: thin DOM layer. It only displays state handed to it; it owns no game logic.

const $ = (id) => document.getElementById(id);
const MODE_LABEL = { auto: 'Full-auto', semi: 'Semi-auto', burst: 'Burst' };

export class HUD {
  constructor() {
    this.el = {
      hpNum: $('hp-num'), blind: $('blind'), armorPips: $('armor-pips'), toast: $('pk-toast'), hpBar: $('hp-bar'), health: $('health'),
      ammo: $('ammo'), mag: $('ammo-mag'), res: $('ammo-res'), wname: $('wname'), mode: $('firemode'),
      slots: [...document.querySelectorAll('.slot')],
      crosshair: $('crosshair'), hit: $('hitmarker'), vignette: $('vignette'),
      reload: $('reload'), reloadBar: document.querySelector('#reload .bar b'), lowammo: $('lowammo'),
      death: $('death'), deathSub: $('death-sub'),
      dbg: { fps: $('dbg-fps'), pos: $('dbg-pos'), speed: $('dbg-speed'), state: $('dbg-state'), spread: $('dbg-spread'), acc: $('dbg-acc') },
    };
    this.flash = 0;
    this._last = {};
  }

  /** Only touch the DOM when a value actually changed (cheap per-frame updates). */
  _set(key, node, text) { if (this._last[key] !== text) { this._last[key] = text; node.textContent = text; } }

  /** Armor pieces worn (0..max) as little pips under the health bar. */
  setArmor(n, max = 5) {
    if (this._last.armor === n) return; this._last.armor = n;
    this.el.armorPips.innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
  }

  /** Short message in the lower middle of the screen ("+20 AMMO", "ARMOR BLOCKED"). */
  toast(text, ms = 1400) {
    const el = this.el.toast; el.textContent = text; el.classList.add('show');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => el.classList.remove('show'), ms);
  }

  setHealth(hp, max) {
    const h = Math.ceil(hp);
    this._set('hp', this.el.hpNum, String(h));
    const r = Math.max(0, hp / max);
    this.el.hpBar.style.width = (r * 100).toFixed(1) + '%';
    this.el.hpBar.style.background = r > 0.5 ? '#4cd964' : r > 0.25 ? '#ffb703' : '#ff4d4d';
    this.el.health.classList.toggle('low', r <= 0.3 && hp > 0);
  }

  setWeapon(state) {
    const w = state.weapon;
    this._set('wname', this.el.wname, w ? w.name : '');
    const util = !!w && (w.melee || w.heal || w.grenade || w.grapple);
    this._set('mode', this.el.mode, util ? (w.melee ? 'Melee' : w.heal ? 'Use when hurt' : w.grenade ? 'Throw' : 'Grapple') : w ? (w.fire.mode === 'burst' ? `${w.fire.burstCount}-round burst` : MODE_LABEL[w.fire.mode]) : '');
    this._set('mag', this.el.mag, w ? (w.melee || w.grapple ? '∞' : String(state.mag)) : '--');
    this._set('res', this.el.res, util ? '' : w ? (state.infinite ? '/ ∞' : `/ ${state.reserve}`) : '');
    const cap = w ? w.mag : 1;
    this.el.ammo.classList.toggle('low', !!w && state.mag > 0 && state.mag <= Math.ceil(cap * 0.25));
    this.el.ammo.classList.toggle('empty', !!w && state.mag === 0);
    // reload bar / warnings
    const rl = state.reloadProgress >= 0;
    this.el.reload.classList.toggle('on', rl);
    if (rl) this.el.reloadBar.style.width = (state.reloadProgress * 100).toFixed(0) + '%';
    const noAmmo = !!w && !util && state.mag === 0 && state.reserve === 0 && !state.infinite;
    const lowWarn = !!w && !util && !rl && state.mag === 0;
    this.el.lowammo.textContent = noAmmo ? 'NO AMMO' : 'RELOAD';
    this.el.lowammo.classList.toggle('on', lowWarn);
    state.slots.forEach((s, i) => {
      const node = this.el.slots[i];
      node.classList.toggle('active', s.active);
      node.classList.toggle('empty', !s.name);
      const label = node.querySelector('span');
      const txt = s.name || '-';
      if (label.textContent !== txt) label.textContent = txt;
    });
  }

  /** gapPx: crosshair gap in pixels (from the weapon's real spread). */
  setCrosshair(gapPx) { this.el.crosshair.style.setProperty('--gap', gapPx.toFixed(1) + 'px'); }
  setScoped(on) { if (this._last.scoped !== on) { this._last.scoped = on; document.body.classList.toggle('scoped', on); } }

  hitMarker(head, killed) {
    const h = this.el.hit;
    h.classList.remove('show', 'head', 'kill');
    void h.getBoundingClientRect();           // restart the CSS transition
    if (killed) h.classList.add('kill'); else if (head) h.classList.add('head');
    h.classList.add('show');
    clearTimeout(this._hmT);
    this._hmT = setTimeout(() => h.classList.remove('show'), 90);
  }

  /** Red screen flash when hurt (strength 0..1). */
  damageFlash(strength = 0.6) { this.flash = Math.max(this.flash, strength); }

  /** Flash grenade: the screen goes white for `sec` seconds (then fades out over the last 1.2 s). */
  blind(sec) { this.blindT = Math.max(this.blindT || 0, sec); }

  /** Called every frame: decays the flash and adds a low-health pulse. */
  updateVignette(dt, hpRatio, alive) {
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.blindT = Math.max(0, (this.blindT || 0) - dt);
    const bo = Math.min(1, this.blindT / 1.2).toFixed(3);
    if (this._last.blind !== bo) { this._last.blind = bo; this.el.blind.style.opacity = bo; }
    const pulse = alive && hpRatio < 0.3 ? (0.18 + 0.12 * Math.sin(performance.now() / 160)) * (1 - hpRatio / 0.3) * 2 : 0;
    this.el.vignette.style.opacity = Math.min(1, this.flash + pulse).toFixed(3);
  }

  setDead(dead, secondsLeft = 0, text = null) {
    document.body.classList.toggle('dead', dead);
    if (dead) this._set('deadsub', this.el.deathSub, text ?? `Respawning in ${Math.max(0, Math.ceil(secondsLeft))}`);
  }

  setDebug(d) { for (const k in d) this._set('dbg' + k, this.el.dbg[k], d[k]); }
}
