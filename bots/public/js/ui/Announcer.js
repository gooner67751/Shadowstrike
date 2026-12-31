// Callouts for your multi-kills (quick succession) and streaks (without dying).
const MULTI = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'MULTI KILL'];
const STREAK = { 3: 'KILLING SPREE', 5: 'RAMPAGE', 7: 'UNSTOPPABLE', 10: 'LEGENDARY' };

export class Announcer {
  constructor(sfx) {
    this.sfx = sfx; this.reset();
    const el = (this.el = document.createElement('div'));
    el.style.cssText = 'position:fixed;left:0;right:0;top:22%;text-align:center;pointer-events:none;z-index:6;opacity:0;transition:opacity .2s;font:900 40px "Segoe UI",system-ui,sans-serif;color:#ffd166;text-shadow:0 0 18px #a06bff';
    document.body.appendChild(el);
  }
  reset() { this.streak = 0; this.multi = 0; this.lastKill = -99; }
  kill() {
    const now = performance.now() / 1000;
    this.multi = now - this.lastKill < 4 ? this.multi + 1 : 1; this.lastKill = now; this.streak++;
    const lines = [MULTI[Math.min(4, this.multi)], STREAK[this.streak]].filter(Boolean);
    if (!lines.length) return;
    this.el.textContent = lines.join('  •  '); this.el.style.opacity = 1;
    clearTimeout(this.timer); this.timer = setTimeout(() => { this.el.style.opacity = 0; }, 1800);
    const s = this.sfx; if (!s.ctx) return;
    const base = 440 + 60 * Math.min(8, this.streak);
    [1, 1.25, 1.5].forEach((k, i) => s._tone(s._t + i * 0.09, base * k, base * k, 0.16, 0.22, 'triangle'));
  }
}
