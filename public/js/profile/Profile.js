import { DEFAULT_LOADOUT, validForSlot } from '../../../shared/weapons.js';

// Player profile: username, loadout, lifetime stats. Stored in this browser (localStorage) for now;
// M7 moves it to the server so it follows the account.
const KEY = 'arena-strike.profile.v1';
export const DEFAULT_STATS = { kills: 0, deaths: 0, wins: 0, losses: 0, damage: 0, playtime: 0, xp: 0 };

export function levelFromXp(xp) {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
  const floor = 100 * (level - 1) ** 2, next = 100 * level ** 2;
  return { level, into: xp - floor, needed: next - floor };
}

export function loadProfile() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  const name = typeof saved.username === 'string' && saved.username.trim() ? saved.username.trim().slice(0, 16) : 'Player' + Math.floor(1000 + Math.random() * 9000);
  const lo = saved.loadout || {};
  const profile = {
    username: name,
    loadout: {
      primary: validForSlot('primary', lo.primary) ? lo.primary : DEFAULT_LOADOUT.primary,
      secondary: validForSlot('secondary', lo.secondary) ? lo.secondary : DEFAULT_LOADOUT.secondary,
      utility1: validForSlot('utility1', lo.utility1) ? lo.utility1 : null,
      utility2: validForSlot('utility2', lo.utility2) ? lo.utility2 : null,
    },
    stats: { ...DEFAULT_STATS, ...(saved.stats || {}) },
  };
  saveProfile(profile);
  return profile;
}

export function saveProfile(profile) {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* storage blocked: keep playing */ }
}
