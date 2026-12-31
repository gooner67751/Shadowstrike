// Procedural sound effects (WebAudio, no asset files). Every weapon gets its own "profile":
// a low thump, a bright crack, and a filtered noise tail, shaped differently per gun.
// M8 expands this (spatial audio, footsteps, music); the API below stays the same.

const PROFILES = {
  //          thump: [f0, f1, dur, gain]   crack: [freq, q, dur, gain]   tail: [freq, dur, gain]
  rifle:   { thump: [150, 55, 0.12, 0.7], crack: [2200, 0.8, 0.07, 0.8], tail: [900, 0.25, 0.25] },
  smg:     { thump: [190, 75, 0.08, 0.5], crack: [3000, 0.8, 0.05, 0.7], tail: [1400, 0.12, 0.18] },
  shotgun: { thump: [95, 35, 0.3, 1.0],   crack: [1200, 0.6, 0.13, 1.0], tail: [500, 0.55, 0.5] },
  sniper:  { thump: [75, 28, 0.5, 1.0],   crack: [1800, 0.7, 0.11, 1.0], tail: [320, 1.1, 0.6] },
  burst:   { thump: [160, 60, 0.1, 0.65], crack: [2800, 0.9, 0.06, 0.8], tail: [1000, 0.2, 0.22] },
  pistol:  { thump: [210, 90, 0.08, 0.5], crack: [3200, 0.8, 0.05, 0.7], tail: [1300, 0.15, 0.22] },
  revolver:{ thump: [125, 50, 0.2, 0.8],  crack: [1700, 0.7, 0.09, 0.9], tail: [600, 0.5, 0.4] },
  mpistol: { thump: [230, 100, 0.05, 0.35], crack: [3600, 0.8, 0.04, 0.6], tail: [1600, 0.1, 0.15] },
  cannon:  { thump: [85, 30, 0.35, 1.0],  crack: [1300, 0.6, 0.1, 1.0], tail: [450, 0.7, 0.5] },
};

export class Sfx {
  constructor() { this.ctx = null; this.master = null; this.noiseBuf = null; this.volume = 0.5; }

  /** Must be called from a user gesture (the PLAY click) to satisfy browser autoplay rules. */
  init() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const comp = this.ctx.createDynamicsCompressor();
        this.master = this.ctx.createGain(); this.master.gain.value = this.volume;
        this.master.connect(comp); comp.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { console.warn('Audio unavailable', e); this.ctx = null; }
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  _noise(at, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.002 } = {}) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(at, Math.random() * 0.5); src.stop(at + dur + 0.05);
  }

  _tone(at, f0, f1, dur, gain, type = 'sine') {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(this.master); o.start(at); o.stop(at + dur + 0.02);
  }

  get _t() { return this.ctx.currentTime + 0.005; }

  shoot(profile = 'rifle') {
    if (!this.ctx) return;
    const p = PROFILES[profile] || PROFILES.rifle, t = this._t;
    this._tone(t, p.thump[0] * (0.95 + Math.random() * 0.1), p.thump[1], p.thump[2], p.thump[3]);
    this._noise(t, p.crack[2], { freq: p.crack[0], q: p.crack[1], gain: p.crack[3] });
    this._noise(t, p.tail[1], { type: 'lowpass', freq: p.tail[0], gain: p.tail[2], attack: 0.01 });
  }

  slash() { if (!this.ctx) return; const t = this._t; this._noise(t, 0.14, { type: 'bandpass', freq: 2600, q: 1.2, gain: 0.35, attack: 0.01 }); this._tone(t, 900, 300, 0.1, 0.12, 'triangle'); }
  heal() { if (!this.ctx) return; const t = this._t; this._tone(t, 520, 780, 0.18, 0.25, 'sine'); this._tone(t + 0.14, 780, 1040, 0.25, 0.22, 'sine'); }

  _click(at, freq = 1800, gain = 0.25, dur = 0.03) { this._noise(at, dur, { type: 'bandpass', freq, q: 3, gain, attack: 0.001 }); this._tone(at, freq * 0.5, freq * 0.25, dur, gain * 0.5, 'square'); }

  empty() { if (!this.ctx) return; this._click(this._t, 1400, 0.3, 0.04); }

  reload(def) {
    if (!this.ctx) return;
    const t = this._t, r = def.reload;
    if (r.type === 'shell') { this._click(t + 0.05, 900, 0.2); return; }
    const dur = r.time;
    this._click(t + dur * 0.18, 1100, 0.3, 0.05);            // mag release
    this._noise(t + dur * 0.3, 0.15, { type: 'bandpass', freq: 700, q: 1, gain: 0.12 });   // mag slide
    this._click(t + dur * 0.68, 1500, 0.4, 0.05);            // mag seat
    this._click(t + dur * 0.88, 2200, 0.3, 0.035);           // charging handle
  }

  shell() { if (this.ctx) this._click(this._t, 1000, 0.3, 0.05); }
  reloadDone() { /* the final click is part of reload() */ }
  switchWeapon() { if (!this.ctx) return; const t = this._t; this._noise(t, 0.09, { type: 'bandpass', freq: 600, q: 1, gain: 0.2 }); this._click(t + 0.08, 1300, 0.2); }

  hit(head, killed) {
    if (!this.ctx) return;
    const t = this._t;
    if (killed) { this._tone(t, 520, 260, 0.18, 0.35, 'triangle'); this._tone(t + 0.05, 780, 390, 0.22, 0.25, 'triangle'); return; }
    this._tone(t, head ? 1900 : 1200, head ? 1500 : 900, 0.06, 0.28, 'triangle');
    if (head) this._tone(t + 0.03, 2600, 2200, 0.07, 0.2, 'triangle');
  }

  step(vol = 0.2, pan = 0) {
    if (!this.ctx) return;
    const out = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null, master = this.master;
    if (out) { out.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(master); this.master = out; }
    this._noise(this._t, 0.09, { type: 'lowpass', freq: 450, gain: vol, attack: 0.004 });
    this.master = master;
  }
  streak(level = 2) {
    if (!this.ctx) return; const t = this._t, n = Math.min(5, 1 + level);
    for (let i = 0; i < n; i++) this._tone(t + i * 0.07, 440 * 1.26 ** i, 440 * 1.26 ** i, 0.12, 0.22, 'triangle');
  }
  hurt() { if (!this.ctx) return; const t = this._t; this._tone(t, 110, 55, 0.22, 0.6); this._noise(t, 0.18, { type: 'lowpass', freq: 700, gain: 0.5 }); }
  death() { if (!this.ctx) return; const t = this._t; this._tone(t, 220, 40, 0.9, 0.6, 'sawtooth'); this._noise(t, 0.7, { type: 'lowpass', freq: 400, gain: 0.5 }); }
  respawn() { if (!this.ctx) return; const t = this._t; this._tone(t, 330, 660, 0.25, 0.25, 'triangle'); }
  pickup() { if (!this.ctx) return; const t = this._t; this._tone(t, 520, 780, 0.09, 0.25, 'triangle'); this._tone(t + 0.08, 780, 1040, 0.12, 0.25, 'triangle'); }
  throwGrenade() { if (!this.ctx) return; const t = this._t; this._noise(t, 0.12, { type: 'bandpass', freq: 900, gain: 0.25 }); }
  grapple() { if (!this.ctx) return; const t = this._t; this._tone(t, 900, 300, 0.12, 0.25, 'square'); this._noise(t + 0.02, 0.1, { type: 'highpass', freq: 2500, gain: 0.25 }); }
  /** Explosion-ish sounds for each grenade kind; `near` 0..1 scales the volume with distance. */
  boom(kind, near = 1) {
    if (!this.ctx) return; const t = this._t, v = Math.max(0.15, near);
    if (kind === 'frag') { this._tone(t, 120, 30, 0.6, 0.8 * v, 'sawtooth'); this._noise(t, 0.55, { type: 'lowpass', freq: 900, gain: 0.9 * v }); }
    else if (kind === 'shockwave') { this._tone(t, 220, 40, 0.5, 0.7 * v, 'sine'); this._noise(t, 0.3, { type: 'lowpass', freq: 500, gain: 0.5 * v }); }
    else if (kind === 'vortex') { this._tone(t, 60, 400, 0.5, 0.6 * v, 'sine'); this._noise(t, 0.4, { type: 'bandpass', freq: 700, gain: 0.4 * v }); }
    else if (kind === 'flash') { this._tone(t, 3200, 2800, 0.5, 0.25 * v, 'sine'); this._noise(t, 0.12, { type: 'highpass', freq: 3000, gain: 0.6 * v }); }
    else if (kind === 'smoke') this._noise(t, 0.9, { type: 'bandpass', freq: 1800, gain: 0.35 * v });
    else if (kind === 'incendiary') { this._noise(t, 0.7, { type: 'lowpass', freq: 1200, gain: 0.6 * v }); this._tone(t, 180, 60, 0.4, 0.4 * v, 'triangle'); }
  }
}
