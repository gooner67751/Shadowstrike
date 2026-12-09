// Skins & tags screen: shows every skin (owned / locked with what it takes), lets you equip the ones you own, and explains the name tags.
import { SKINS, TAGS, TAG_ORDER, skinUnlocked, skinProgress, getSkin, usableSkin } from '../../../shared/cosmetics.js';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class SkinsUI {
  /** profile = the live profile object; onEquip(skinId) saves it. */
  constructor({ root, grid, tagsEl, close, profile, onEquip }) { this.root = root; this.grid = grid; this.tagsEl = tagsEl; this.profile = profile; this.onEquip = onEquip; close.addEventListener('click', () => this.hide()); }
  get isOpen() { return this.root.classList.contains('open'); }
  show() { this.render(); this.root.classList.add('open'); }
  hide() { this.root.classList.remove('open'); }

  render() {
    const p = this.profile, worn = usableSkin(p.skin, p);
    this.grid.textContent = '';
    for (const s of SKINS) {
      const own = skinUnlocked(s, p);
      const card = document.createElement('button'); card.type = 'button'; card.className = 'skin' + (own ? '' : ' locked') + (worn === s.id ? ' worn' : '');
      const sw = document.createElement('div'); sw.className = 'skin-sw';
      sw.style.background = `linear-gradient(180deg, ${hex(s.head)} 0 18%, ${hex(s.body)} 18% 62%, ${hex(s.limbs)} 62% 100%)`;
      if (s.glow) sw.style.boxShadow = `0 0 14px ${hex(s.glow === 0x333333 ? 0xff5ad1 : s.glow)}`;
      if (s.alpha) sw.style.opacity = '0.6';
      if (s.anim === 'rainbow') sw.classList.add('rainbow');
      const name = document.createElement('b'); name.textContent = s.name;
      const sub = document.createElement('small');
      sub.textContent = worn === s.id ? 'EQUIPPED' : own ? 'OWNED - CLICK TO WEAR' : 'LOCKED: ' + s.how + (skinProgress(s, p) ? ` (${skinProgress(s, p)})` : '');
      card.append(sw, name, sub);
      if (own) card.addEventListener('click', () => { p.skin = s.id; this.onEquip(s.id); this.render(); });
      this.grid.appendChild(card);
    }
    this.tagsEl.textContent = '';
    const mine = new Set(p.tags || []);
    const head = document.createElement('p'); head.className = 'tags-mine';
    head.textContent = mine.size ? 'YOUR TAGS: ' + [...mine].map((t) => `[${t}]`).join(' ') : 'YOUR TAGS: none yet (log in to an account to earn tags)';
    this.tagsEl.appendChild(head);
    for (const t of TAG_ORDER) {
      const row = document.createElement('div'); row.className = 'tag-row';
      const b = document.createElement('b'); b.textContent = `[${t}]`; b.style.color = TAGS[t].color;
      const s = document.createElement('span'); s.textContent = ' ' + TAGS[t].text + (mine.has(t) ? '  (you have it)' : '');
      row.append(b, s); this.tagsEl.appendChild(row);
    }
    const note = document.createElement('p'); note.className = 'tags-note'; note.textContent = 'Others see your skin on your character. You see yours here and in the lobby mirror of other players, since you play in first person.';
    this.tagsEl.appendChild(note);
  }
}
export { getSkin };
