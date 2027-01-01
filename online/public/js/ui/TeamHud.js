// Team banner, team tags over players' heads, and the spawn protection countdown.
export class TeamHud {
  constructor() { this.el = null; this.reset(); }
  reset() { this.info = null; this.safeUntil = 0; if (this.el) this.el.textContent = ''; }
  protect(seconds) { this.safeUntil = performance.now() + seconds * 1000; }
  update(myId, remotes) {
    const lines = [];
    const i = this.info;
    if (i) {
      const mine = i.teams[myId];
      lines.push(`RED ${i.score.red}  -  ${i.score.blue} BLUE`, i.sitting === myId ? 'YOU SIT OUT THIS ROUND' : mine ? `YOU ARE ON ${mine.toUpperCase()}` : '');
      for (const [id, r] of remotes || []) {
        const team = i.teams[id], d = r.d;
        if (!team || !d.setName) continue;
        const want = `${team === 'red' ? '🔴' : '🔵'} ${r.name}`;
        if (d.nameText !== want) d.setName(want);
      }
    }
    const left = Math.ceil((this.safeUntil - performance.now()) / 1000);
    if (left > 0) lines.push(`SPAWN PROTECTION ${left}s`);
    if (!this.el) {
      if (!lines.length) return;
      this.el = document.createElement('div');
      this.el.style.cssText = 'position:fixed;left:0;right:0;top:16%;text-align:center;white-space:pre;pointer-events:none;z-index:6;color:#fff;font:800 18px/1.6 "Segoe UI",system-ui,sans-serif;text-shadow:0 2px 6px #000';
      document.body.appendChild(this.el);
    }
    const text = lines.filter(Boolean).join('\n');
    if (text !== this.el.textContent) this.el.textContent = text;
  }
}
