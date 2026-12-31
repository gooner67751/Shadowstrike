// Map vote panel shown in the waiting arena. Z and X vote (the mouse is busy aiming).
export class Vote {
  constructor() { this.el = null; this.reset(); }
  reset() { this.counts = [0, 0]; this.mine = null; this.render(0, []); }
  render(seconds, names) {
    if (!seconds) { if (this.el) this.el.style.display = 'none'; return; }
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.style.cssText = 'position:fixed;left:50%;top:62%;transform:translateX(-50%);z-index:6;pointer-events:none;background:#140f22ee;border:2px solid #a06bff;border-radius:12px;padding:12px 24px;text-align:center;white-space:pre;color:#e6ebf5;font:700 16px/1.8 "Segoe UI",system-ui,sans-serif';
      document.body.appendChild(this.el);
    }
    const rows = names.map((n, i) => `[${'ZX'[i]}]  ${n}  -  ${this.counts[i]} vote${this.counts[i] === 1 ? '' : 's'}${this.mine === i ? '  ✔' : ''}`);
    this.el.textContent = [`VOTE FOR A MAP  (${seconds}s)`, ...rows].join('\n');
    this.el.style.display = 'block';
  }
}
