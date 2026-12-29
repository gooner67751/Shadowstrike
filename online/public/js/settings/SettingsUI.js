import { KEY_ACTIONS, DEFAULTS, saveSettings, rebind, keyLabel } from './Settings.js';

/** Enter or leave fullscreen (must be called from a click / key press). */
export function toggleFullscreen() {
  try {
    if (document.fullscreenElement) return document.exitFullscreen?.();
    return document.documentElement.requestFullscreen?.();
  } catch { /* browser refused: nothing to do */ }
}

// The settings screen. Every change applies immediately (onChange) and is saved in the browser.
export class SettingsUI {
  constructor(root, settings, onChange) {
    this.root = root; this.s = settings; this.onChange = onChange; this.listening = null;
    root.innerHTML = `
      <div class="st-panel">
        <div class="st-head"><h2>SETTINGS</h2><button id="st-close">CLOSE</button></div>
        <div class="st-body">
          <div class="st-col" id="st-general"></div>
          <div class="st-col"><h3>KEYBINDS</h3><div id="st-keys"></div>
            <p class="st-note">Click a key, then press the new one. Esc cancels. Fire is left mouse button, aim is Shift.</p></div>
        </div>
        <div class="st-foot"><button id="st-reset">RESET TO DEFAULTS</button></div>
      </div>`;
    this.build();
    root.querySelector('#st-close').addEventListener('click', () => this.close());
    root.querySelector('#st-reset').addEventListener('click', () => { this.s = { ...DEFAULTS, binds: {} }; this.commit(); this.build(); });
    window.addEventListener('keydown', (e) => {
      if (!this.listening) { if (e.code === 'Escape' && this.isOpen()) { e.stopPropagation(); this.close(); } return; }
      e.preventDefault(); e.stopPropagation();
      const a = this.listening; this.listening = null;
      if (e.code !== 'Escape') { this.s = { ...this.s, binds: rebind(this.s.binds, a, e.code) }; this.commit(); }
      this.buildKeys();
    }, true);
  }
  isOpen() { return this.root.classList.contains('open'); }
  open() { this.root.classList.add('open'); this.build(); }
  close() { this.listening = null; this.root.classList.remove('open'); }
  commit() { saveSettings(this.s); this.onChange(this.s); }

  build() {
    const g = this.root.querySelector('#st-general');
    const slider = (id, label, min, max, step, val, fmt) => `<label class="st-row"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><b id="${id}-v">${fmt(val)}</b></label>`;
    g.innerHTML = '<h3>CONTROLS</h3>'
      + slider('st-sens', 'Mouse sensitivity', 0.1, 3, 0.05, this.s.sens, (v) => (+v).toFixed(2) + 'x')
      + slider('st-ads', 'Aim-down-sights sensitivity', 0.2, 2, 0.05, this.s.adsSens, (v) => (+v).toFixed(2) + 'x')
      + `<label class="st-row"><span>Invert mouse Y</span><input type="checkbox" id="st-inv" ${this.s.invertY ? 'checked' : ''}></label>`
      + '<h3>VIDEO &amp; AUDIO</h3>'
      + `<div class="st-row"><span>Fullscreen (or press F11)</span><button id="st-fs" class="st-key">${document.fullscreenElement ? 'EXIT FULLSCREEN' : 'GO FULLSCREEN'}</button></div>`
      + slider('st-fov', 'Field of view', 60, 110, 1, this.s.fov, (v) => Math.round(v) + '°')
      + slider('st-vol', 'Volume', 0, 1, 0.05, this.s.volume, (v) => Math.round(v * 100) + '%');
    const bind = (id, key, fmt) => g.querySelector('#' + id).addEventListener('input', (e) => {
      this.s = { ...this.s, [key]: +e.target.value }; g.querySelector('#' + id + '-v').textContent = fmt(+e.target.value); this.commit();
    });
    bind('st-sens', 'sens', (v) => v.toFixed(2) + 'x'); bind('st-ads', 'adsSens', (v) => v.toFixed(2) + 'x');
    bind('st-fov', 'fov', (v) => Math.round(v) + '°'); bind('st-vol', 'volume', (v) => Math.round(v * 100) + '%');
    g.querySelector('#st-inv').addEventListener('change', (e) => { this.s = { ...this.s, invertY: e.target.checked }; this.commit(); });
    g.querySelector('#st-fs').addEventListener('click', () => { toggleFullscreen(); setTimeout(() => this.isOpen() && this.build(), 300); });
    this.buildKeys();
  }

  buildKeys() {
    const k = this.root.querySelector('#st-keys');
    k.innerHTML = KEY_ACTIONS.map(([a, label]) => `<div class="st-row"><span>${label}</span><button class="st-key${this.listening === a ? ' listening' : ''}" data-a="${a}">${this.listening === a ? 'press a key…' : keyLabel(this.s.binds[a] ?? a)}</button></div>`).join('');
    k.querySelectorAll('.st-key').forEach((b) => b.addEventListener('click', () => { this.listening = b.dataset.a; this.buildKeys(); }));
  }
}
