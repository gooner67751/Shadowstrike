// Map vote in the waiting arena. The mouse is freed so the choices can be clicked, then handed back to the game.
export class Vote {
  constructor({ release, resume }) { this.release = release; this.resume = resume; this.root = null; this.counts = [0, 0]; this.mine = null; }
  reset() { this.counts = [0, 0]; this.mine = null; this._close(); }
  _close() { this.root?.remove(); this.root = null; }
  _open() {
    this.release();
    const root = (this.root = document.createElement('div'));
    root.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(root);
  }
  _el(parent, tag, text, css) { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; parent.appendChild(e); return e; }
  render(seconds, names, onPick) {
    if (!seconds) return;
    if (!this.root) { this._open(); this.key = null; }
    const key = [seconds, this.mine, ...this.counts].join();
    if (this.key !== key) {
      const picked = this.mine !== null;
      // full screen while choosing; a small panel that lets clicks through once you have voted
      this.root.style.cssText = 'position:fixed;z-index:1100;display:flex;justify-content:center;color:#e6ebf5;font-family:"Segoe UI",system-ui,sans-serif;'
        + (picked ? 'left:0;right:0;top:62%;pointer-events:none' : 'inset:0;align-items:center;background:rgba(6,4,12,.75)');
      if (!this.box || this.box.parentNode !== this.root || this.picked !== picked) {
        this.root.textContent = ''; this.picked = picked;
        this.box = this._el(this.root, 'div', '', 'background:#140f22;border:2px solid #a06bff;border-radius:12px;padding:16px 28px;text-align:center');
        this.title = this._el(this.box, 'h3', '', 'margin:0 0 8px');
        this.rows = names.map((n, i) => {
          const b = this._el(this.box, picked ? 'div' : 'button', '', picked ? 'margin:4px;font-weight:700' : 'display:block;width:260px;margin:8px auto;padding:14px;border-radius:8px;border:2px solid #a06bff;background:transparent;color:#e6ebf5;font-weight:700;cursor:pointer');
          if (!picked) b.addEventListener('click', (e) => { e.stopPropagation(); this.mine = i; onPick(i); this.resume(); });
          return b;
        });
      }
      this.key = key;
      this.title.textContent = `VOTE FOR A MAP  (${seconds}s)`;
      names.forEach((n, i) => { this.rows[i].textContent = `${n}  -  ${this.counts[i]} vote${this.counts[i] === 1 ? '' : 's'}${this.mine === i ? '  ✔' : ''}`; });
    }
  }
  /** The server picked a map. Anyone who never clicked needs one click to get the mouse back. */
  finish(name) {
    const waiting = this.root && this.mine === null;
    this.counts = [0, 0]; this.mine = null;
    if (!waiting) { this._close(); return; }
    this.root.textContent = '';
    const go = this._el(this.root, 'button', `${name} CHOSEN - CLICK TO PLAY`, 'padding:18px 32px;border-radius:8px;border:2px solid #a06bff;background:#140f22;color:#e6ebf5;font-weight:700;cursor:pointer');
    go.addEventListener('click', (e) => { e.stopPropagation(); this._close(); this.resume(); });
  }
}
