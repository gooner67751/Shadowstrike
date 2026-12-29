// Input: polled keyboard/mouse state + pointer lock. The only module touching DOM input.

const BLOCKED_KEYS = new Set([
  'Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'KeyR', 'KeyQ',
]);

export class Input {
  constructor(domElement) {
    this.el = domElement;
    this.keys = new Set();
    this.pressedThisFrame = new Set();
    this.mouseButtons = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.locked = false;
    this.sensitivity = 0.0022; // radians per pixel
    this.binds = {};           // default key code -> custom key code (see settings)
    this.onLockChange = null;  // (locked:boolean) => void

    document.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (BLOCKED_KEYS.has(e.code) || this._bound(e.code)) e.preventDefault();
      if (!e.repeat) this.pressedThisFrame.add(e.code);
      this.keys.add(e.code);
    });
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseButtons.clear();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    document.addEventListener('mousedown', (e) => {
      if (this.locked) this.mouseButtons.add(e.button);
    });
    document.addEventListener('mouseup', (e) => {
      this.mouseButtons.delete(e.button);
    });
    document.addEventListener('wheel', (e) => {
      if (this.locked) { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }
    }, { passive: false });
    document.addEventListener('contextmenu', (e) => {
      if (this.locked) e.preventDefault();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) {
        this.keys.clear();
        this.mouseButtons.clear();
      }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      console.warn('Pointer lock failed');
    });
  }

  requestLock() {
    const p = this.el.requestPointerLock?.();
    // Some browsers return a promise that rejects if re-locking too soon after Esc.
    if (p && p.catch) p.catch(() => {});
  }

  /** The game asks for keys by their default code ('KeyW'); this maps it to whatever the player rebound it to. */
  setBinds(b) { this.binds = b || {}; this.keys.clear(); }
  _bound(code) { return Object.values(this.binds).includes(code); }
  _codes(code) {
    if (this.binds[code]) return [this.binds[code]];
    if (code === 'ControlLeft') return ['ControlLeft', 'ControlRight', 'KeyC'].filter((c) => c === 'ControlLeft' || !this._bound(c));   // crouch: Ctrl or C by default
    return [code];
  }
  isDown(code) { return this._codes(code).some((c) => this.keys.has(c)); }
  wasPressed(code) { return this._codes(code).some((c) => this.pressedThisFrame.has(c)); }
  mouseDown(button) { return this.mouseButtons.has(button); }

  /** Returns and clears accumulated mouse movement. */
  consumeMouse() {
    const r = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return r;
  }

  /** Returns and clears accumulated wheel notches (sign only). */
  consumeWheel() { const w = this.wheel; this.wheel = 0; return Math.sign(w); }

  /** Call once at the end of every frame. */
  endFrame() {
    this.pressedThisFrame.clear();
  }
}
