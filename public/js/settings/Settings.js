// Player settings, saved in this browser. Pure data + storage (the UI lives in SettingsUI.js).

export const KEY_ACTIONS = [
  // [default key code (what the game code asks for), label]
  ['KeyW', 'Move forward'], ['KeyS', 'Move back'], ['KeyA', 'Move left'], ['KeyD', 'Move right'],
  ['Space', 'Jump'], ['KeyE', 'Sprint'], ['ControlLeft', 'Crouch'],
  ['KeyR', 'Reload'], ['KeyQ', 'Quick swap'],
  ['Digit1', 'Primary weapon (1)'], ['Digit2', 'Secondary weapon (2)'], ['Digit3', 'Utility (3)'], ['Digit4', 'Grenade (4)'],
  ['Tab', 'Standings'], ['KeyF', 'Interact'],
];

export const DEFAULTS = Object.freeze({ sens: 1, adsSens: 1, invertY: false, fov: 80, volume: 0.5, binds: {} });
const STORE = 'shadowstrike.settings.v1';
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Clean up anything read from storage so a broken value can never break the game. */
export function sanitize(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const binds = {}, valid = new Set(KEY_ACTIONS.map((a) => a[0])), used = new Set();
  for (const [k, v] of Object.entries(o.binds || {})) {
    if (valid.has(k) && typeof v === 'string' && v.length < 24 && v !== 'Escape' && !used.has(v)) { binds[k] = v; used.add(v); }
  }
  return { sens: num(o.sens, 0.1, 5, 1), adsSens: num(o.adsSens, 0.1, 3, 1), invertY: !!o.invertY, fov: num(o.fov, 60, 110, 80), volume: num(o.volume, 0, 1, 0.5), binds };
}

export function loadSettings(storage = globalThis.localStorage) {
  try { return sanitize(JSON.parse(storage.getItem(STORE))); } catch { return sanitize(null); }
}
export function saveSettings(s, storage = globalThis.localStorage) {
  try { storage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode: settings last for this visit only */ }
}

/** Rebind `action` (identified by its default code) to `code`. If another action already uses that key they swap. */
export function rebind(binds, action, code) {
  const cur = (a) => binds[a] ?? a;
  const out = { ...binds };
  const clash = KEY_ACTIONS.map((a) => a[0]).find((a) => a !== action && cur(a) === code);
  if (clash) out[clash] = cur(action);
  out[action] = code;
  for (const k of Object.keys(out)) if (out[k] === k) delete out[k];
  return out;
}

export function keyLabel(code) {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('ControlLeft', 'Ctrl').replace('ControlRight', 'R-Ctrl')
    .replace('ShiftLeft', 'Shift').replace('ShiftRight', 'R-Shift').replace('AltLeft', 'Alt').replace(/^Arrow/, '');
}
