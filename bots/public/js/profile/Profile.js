import { DEFAULT_LOADOUT, validForSlot } from '../../../shared/weapons.js';

// Player profile: username, loadout, lifetime stats. A copy lives in this browser (localStorage) so the game works
// offline; when the server is reachable it keeps the real copy (see syncProfile / pushPrefs) and is the only thing
// that can change your stats. Identity = a secret token kept in this browser: a guest token, or the session token you get when you log in to an account.
const KEY = 'arena-strike.bots.profile.v1';
export const DEFAULT_STATS = { kills: 0, deaths: 0, wins: 0, losses: 0, damage: 0, playtime: 0, xp: 0 };

export function levelFromXp(xp) {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
  const floor = 100 * (level - 1) ** 2, next = 100 * level ** 2;
  return { level, into: xp - floor, needed: next - floor };
}

export function loadProfile() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  const name = typeof saved.username === 'string' && saved.username.trim() ? saved.username.trim().slice(0, 16) : 'Guest' + Math.floor(1000 + Math.random() * 9000);
  const lo = saved.loadout || {};
  const profile = {
    username: name,
    loadout: {
      primary: validForSlot('primary', lo.primary) ? lo.primary : DEFAULT_LOADOUT.primary,
      secondary: validForSlot('secondary', lo.secondary) ? lo.secondary : DEFAULT_LOADOUT.secondary,
      utility1: validForSlot('utility1', lo.utility1) ? lo.utility1 : DEFAULT_LOADOUT.utility1,
      utility2: validForSlot('utility2', lo.utility2) ? lo.utility2 : DEFAULT_LOADOUT.utility2,
    },
    stats: { ...DEFAULT_STATS, ...(saved.stats || {}) },
    rating: Number.isFinite(saved.rating) ? saved.rating : 1000,     // the server's copy is the real one
    games: Number.isFinite(saved.games) ? saved.games : 0,
    peak: Number.isFinite(saved.peak) ? saved.peak : (Number.isFinite(saved.rating) ? saved.rating : 1000),
    skin: typeof saved.skin === 'string' ? saved.skin : 'default',
    ach: saved.ach && typeof saved.ach === 'object' ? saved.ach : {},
    tags: Array.isArray(saved.tags) ? saved.tags : [],
  };
  saveProfile(profile);
  return profile;
}

export function saveProfile(profile) {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* storage blocked: keep playing */ }
}

