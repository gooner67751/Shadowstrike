// Skins, achievements and name tags. Pure data + rules, used by the server (to decide what you own) and the client (to show it).
// The harder the unlock, the cooler the skin.

/** Achievements the server can award (profile.ach[id] = time). */
export const ACHIEVEMENTS = {
  match_win: { name: 'VICTOR', text: 'Win a match' },
  hunter: { name: 'HEADHUNTER', text: 'Get 5 headshot kills in one match' },
  flawless_round: { name: 'FLAWLESS ROUND', text: 'Win a Deathmatch round without taking any damage' },
  gg_win: { name: 'GUN GAME CHAMPION', text: 'Win a Gun Game match' },
  untouchable: { name: 'UNTOUCHABLE', text: 'Win a whole Deathmatch without taking any damage' },
};

/** body = torso, limbs = legs + arms, head. glow = emissive colour, anim = 'pulse' | 'rainbow', alpha < 1 = see-through. */
export const SKINS = [
  { id: 'default', name: 'Recruit', body: 0x6a7893, limbs: 0x3a4256, head: 0xffd23f, req: null, how: 'Everyone has it' },
  { id: 'sunset', name: 'Sunset', body: 0xff8a3d, limbs: 0x7a3b2e, head: 0xffd23f, req: { stat: 'kills', n: 10 }, how: 'Get 10 kills in total' },
  { id: 'cobalt', name: 'Cobalt', body: 0x2f6bff, limbs: 0x1f3a7a, head: 0xcfe0ff, req: { rating: 1100 }, how: 'Reach rating 1100' },
  { id: 'verdant', name: 'Verdant', body: 0x2fbf5a, limbs: 0x1e4d2b, head: 0xd8ffd0, req: { ach: 'match_win' }, how: 'Win a match' },
  { id: 'crimson', name: 'Crimson', body: 0xd1243a, limbs: 0x4a0f18, head: 0xffc9d0, req: { rating: 1300 }, how: 'Reach rating 1300' },
  { id: 'hunter', name: 'Hunter', body: 0x5a6b3a, limbs: 0x2f3a1c, head: 0xc2b280, req: { ach: 'hunter' }, how: 'Get 5 headshot kills in one match' },
  { id: 'frost', name: 'Frost', body: 0xbfe8ff, limbs: 0x5b86a8, head: 0xffffff, glow: 0x1a4a66, req: { ach: 'flawless_round' }, how: 'Win a Deathmatch round without taking damage' },
  { id: 'gold', name: 'Gold', body: 0xffcc33, limbs: 0x8a6a10, head: 0xfff2b0, glow: 0x3a2a00, req: { rating: 1500 }, how: 'Reach rating 1500' },
  { id: 'voltage', name: 'Voltage', body: 0x2a2aff, limbs: 0x111133, head: 0xffff66, glow: 0x1111aa, anim: 'pulse', req: { ach: 'gg_win' }, how: 'Win a Gun Game match' },
  { id: 'obsidian', name: 'Obsidian', body: 0x16161f, limbs: 0x0b0b10, head: 0xff2a2a, glow: 0x440000, req: { rating: 1800 }, how: 'Reach rating 1800' },
  { id: 'phantom', name: 'Phantom', body: 0x99fff6, limbs: 0x66ffee, head: 0xffffff, glow: 0x22ccbb, alpha: 0.45, anim: 'pulse', req: { ach: 'untouchable' }, how: 'Win a whole Deathmatch without taking ANY damage' },
  { id: 'prism', name: 'Prism', body: 0xff5ad1, limbs: 0x5a5aff, head: 0xffffff, glow: 0x333333, anim: 'rainbow', req: { rating: 2200 }, how: 'Reach rating 2200' },
];
const BY_ID = new Map(SKINS.map((s) => [s.id, s]));
export const getSkin = (id) => BY_ID.get(id) || SKINS[0];
export const isSkinId = (id) => typeof id === 'string' && BY_ID.has(id);

/** Does this profile own the skin? profile = { rating, peak, stats, ach }. Rating skins use your PEAK rating, so losing points never takes a skin away. */
export function skinUnlocked(skin, p = {}) {
  const r = skin.req; if (!r) return true;
  if (r.rating) return Math.max(p.peak || 0, p.rating || 0) >= r.rating;
  if (r.ach) return !!(p.ach && p.ach[r.ach]);
  if (r.stat) return (p.stats?.[r.stat] || 0) >= r.n;
  return false;
}
export const unlockedSkins = (p) => SKINS.filter((s) => skinUnlocked(s, p)).map((s) => s.id);
/** The skin you will actually wear: the one you picked if you own it, otherwise the default. */
export const usableSkin = (id, p) => { const s = BY_ID.get(id); return s && skinUnlocked(s, p) ? s.id : 'default'; };

/** Progress text for a locked skin, e.g. "Rating 1042 / 1100". */
export function skinProgress(skin, p = {}) {
  const r = skin.req; if (!r) return '';
  if (r.rating) return `Rating ${Math.max(p.peak || 0, p.rating || 0)} / ${r.rating}`;
  if (r.stat) return `${Math.min(p.stats?.[r.stat] || 0, r.n)} / ${r.n} ${r.stat}`;
  return '';
}

/** Name tags. Shown before the name, at most TAG_MAX of them, most important first. */
export const TAGS = {
  DEV: { color: '#ff4d4d', text: 'The developer of this game' },
  LEGEND: { color: '#ff5ad1', text: 'Rating 2200 or more' },
  ELITE: { color: '#c28bff', text: 'Rating 1800 or more' },
  PRO: { color: '#4cd9ff', text: 'Rating 1500 or more' },
  GHOST: { color: '#99fff6', text: 'Won a Deathmatch without taking any damage' },
  OG: { color: '#ffb703', text: 'Joined during the first stages of the game' },
};
export const TAG_MAX = 2;
export const TAG_ORDER = ['DEV', 'LEGEND', 'ELITE', 'PRO', 'GHOST', 'OG'];
export const RATING_TAGS = [['LEGEND', 2200], ['ELITE', 1800], ['PRO', 1500]];

/** Compute a player's tags. info = { dev: bool, og: bool }. Only real accounts get tags (a guest has no identity to attach one to). */
export function tagsFor(p, { dev = false, og = false } = {}) {
  if (!p || p.guest) return [];
  const out = [];
  if (dev) out.push('DEV');
  const rt = RATING_TAGS.find(([, min]) => (p.rating || 0) >= min); if (rt) out.push(rt[0]);
  if (p.ach?.untouchable) out.push('GHOST');
  if (og) out.push('OG');
  return out.slice(0, TAG_MAX);
}
export const tagText = (tags) => (Array.isArray(tags) && tags.length ? tags.filter((t) => TAGS[t]).map((t) => `[${t}]`).join('') + ' ' : '');
