// Announcements for quick multi-kills and kill streaks.
const MULTI = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'MULTI KILL'];
const STREAK = { 3: 'KILLING SPREE', 5: 'UNSTOPPABLE', 8: 'LEGENDARY' };

export class Streaks {
  constructor() { this.onAnnounce = null; this.el = null; this.reset(); }
  reset() { this.runs = new Map(); this.multi = 0; this.lastKill = -Infinity; }
  add(e, myId, now = performance.now() / 1000) {
    this.runs.delete(e.victimId);
    if (e.victimId === myId) this.multi = 0;
    if (!e.killerId || e.killerId === e.victimId) return null;
    const run = (this.runs.get(e.killerId) || 0) + 1; this.runs.set(e.killerId, run);
    let text = null, level = 0;
    if (e.killerId === myId) {
      this.multi = now - this.lastKill < 4 ? this.multi + 1 : 1; this.lastKill = now;
      const multi = MULTI[Math.min(this.multi, 4)];
      text = [multi, STREAK[run]].filter(Boolean).join(' · ') || null;
      level = Math.max(this.multi, STREAK[run] ? run : 0);
    } else if (run === 5) { text = `${e.killerName} IS UNSTOPPABLE`; level = 1; }
    if (text) this.show(text, level);
    return text;
  }
  show(text, level) {
    this.onAnnounce?.(level);
    if (!globalThis.document?.body) return;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.style.cssText = 'position:fixed;left:0;right:0;top:28%;text-align:center;pointer-events:none;z-index:6;color:#ffd35a;font:800 34px "Segoe UI",system-ui,sans-serif;letter-spacing:4px;text-shadow:0 2px 8px #000;transition:opacity .4s';
      document.body.appendChild(this.el);
    }
    this.el.textContent = text; this.el.style.opacity = 1;
    clearTimeout(this.timer); this.timer = setTimeout(() => { this.el.style.opacity = 0; }, 1600);
    this.timer.unref?.();
  }
}
