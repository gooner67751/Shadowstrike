import { WEAPON_LIST, SLOT, UTILITIES, getWeapon, getUtility, validForSlot, ttkBody } from '../../../shared/weapons.js';

// Loadout screen: four slot cards on the left, the options for the selected slot on the right.
// Plain DOM + event delegation. Choosing an option updates the profile immediately (and calls onChange so the
// caller can save it and refresh the 3D previews), so there is nothing to "apply".

export const SLOT_KEYS = ['primary', 'secondary', 'utility1', 'utility2'];
const SLOT_LABEL = { primary: 'PRIMARY WEAPON', secondary: 'SECONDARY WEAPON', utility1: 'PRIMARY UTILITY', utility2: 'SECONDARY UTILITY' };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Rows for the stat bars: [label, 0..1 fill, text]. */
export function weaponStatRows(w) {
  if (w.grapple) return [['RANGE', clamp01(w.grapple.range / 120), `${w.grapple.range} m`], ['COOLDOWN', clamp01(1 - (60 / w.fire.rpm) / 6), `${(60 / w.fire.rpm).toFixed(1)} s`], ['PULL SPEED', clamp01(w.grapple.speed / 40), `${w.grapple.speed} m/s`], ['MAGAZINE', 1, 'Unlimited'], ['MOBILITY', clamp01((w.moveMult - 0.75) / 0.35), `${Math.round(w.moveMult * 100)}%`], ['DAMAGE', 0, 'None'], ['TIME TO KILL', 0, 'No damage']];
  const total = w.damage * w.pellets;
  const ttk = ttkBody(w);
  const shots = Math.ceil(100 / total);
  return [
    ['DAMAGE', clamp01(total / 110), w.pellets > 1 ? `${w.damage} x ${w.pellets}` : String(w.damage)],
    ['FIRE RATE', clamp01(w.fire.rpm / 1000), `${w.fire.rpm} RPM`],
    ['RANGE', clamp01(w.range.falloffEnd / 120), `${w.range.falloffEnd} m`],
    ['MAGAZINE', clamp01(w.mag / 100), `${w.mag} / ${w.reserve}`],
    ['MOBILITY', clamp01((w.moveMult - 0.75) / 0.35), `${Math.round(w.moveMult * 100)}%`],
    ['HEADSHOT', clamp01((w.headMult - 1) / 1.6), `x${w.headMult}`],
    ['TIME TO KILL', clamp01(1 - ttk / 1.4), shots === 1 ? '1 shot' : `${ttk.toFixed(2)} s`],
  ];
}

export class LoadoutUI {
  /** @param {{slots: HTMLElement, options: HTMLElement, note: HTMLElement}} els */
  constructor(els, profile, onChange = () => {}) {
    this.els = els; this.profile = profile; this.onChange = onChange;
    this.selected = 'primary';
    els.slots.addEventListener('click', (e) => {
      const card = e.target.closest?.('[data-slotkey]');
      if (card) this.selectSlot(card.dataset.slotkey);
    });
    els.options.addEventListener('click', (e) => {
      const opt = e.target.closest?.('[data-id]');
      if (opt) this.select(this.selected, opt.dataset.id || null);
    });
    this.render();
  }

  open() { this.render(); }

  selectSlot(key) { if (SLOT_KEYS.includes(key)) { this.selected = key; this.render(); } }

  /** Choose `id` for slot `key` (id null = empty, utilities only). Returns false if it isn't allowed there. */
  select(key, id) {
    if (!SLOT_KEYS.includes(key)) return false;
    if (id === null || id === '') { return false; }
    else if (!validForSlot(key, id)) return false;
    this.profile.loadout[key] = id;
    this.onChange(this.profile.loadout);
    this.render();
    return true;
  }

  _name(key) {
    const id = this.profile.loadout[key];
    if (!id) return 'Empty';
    return (key.startsWith('utility') ? getUtility(id) : getWeapon(id)).name;
  }

  render() {
    const lo = this.profile.loadout;
    this.els.slots.innerHTML = SLOT_KEYS.map((k, i) =>
      `<div class="slotcard${k === this.selected ? ' active' : ''}" data-slotkey="${k}"><kbd>${i + 1}</kbd>` +
      `<div><small>${SLOT_LABEL[k]}</small><b>${esc(this._name(k))}</b></div></div>`).join('');

    const key = this.selected;
    let html = '';
    if (key === 'primary' || key === 'secondary') {
      const slot = key === 'primary' ? SLOT.PRIMARY : SLOT.SECONDARY;
      html = WEAPON_LIST.filter((w) => w.slot === slot).map((w) => {
        const rows = weaponStatRows(w).map(([l, f, t]) =>
          `<div class="st"><span>${l}</span><div class="bar"><i style="width:${Math.round(f * 100)}%"></i></div><b>${esc(t)}</b></div>`).join('');
        return `<div class="opt${lo[key] === w.id ? ' sel' : ''}" data-id="${w.id}"><div class="opt-top"><b>${esc(w.name)}</b><em>${esc(w.fire.mode.toUpperCase())}</em></div>` +
          `<p>${esc(w.desc)}</p><div class="stats">${rows}</div></div>`;
      }).join('');
      this.els.note.textContent = 'Changes are saved automatically and show up on the pedestal.';
    } else {
      const slot = key === 'utility1' ? SLOT.UTILITY_1 : SLOT.UTILITY_2;
      html = UTILITIES.filter((u) => u.slot === slot).map((u) =>
        `<div class="opt${lo[key] === u.id ? ' sel' : ''}" data-id="${u.id}"><div class="opt-top"><b>${esc(u.name)}</b>` +
        `</div><p>${esc(u.desc)}</p></div>`).join('');
      this.els.note.textContent = 'In a match: press 3 for your primary utility and press 4 for your secondary one. Grenades are thrown with the fire button and you get one per life.';
    }
    this.els.options.innerHTML = html;
  }
}
