import { DEFAULT_LOADOUT, validForSlot } from '../../../shared/weapons.js';

// Player profile: username, loadout, lifetime stats. A copy lives in this browser (localStorage) so the game works
// offline; when the server is reachable it keeps the real copy (see syncProfile / pushPrefs) and is the only thing
// that can change your stats. Identity = a secret token kept in this browser: a guest token, or the session token you get when you log in to an account.
const server = () => (globalThis.SERVER_URL || `${location.protocol}//${location.host}`).replace(/\/+$/, '');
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

const TOKEN_KEY = 'arena-strike.token.v1';
let memToken = null;
export function getToken() {
  try { const t = localStorage.getItem(TOKEN_KEY); if (t && /^[A-Za-z0-9_-]{16,128}$/.test(t)) return t; } catch { /* blocked */ }
  if (!memToken) {
    const b = new Uint8Array(24); (globalThis.crypto || { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(b);
    memToken = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  try { localStorage.setItem(TOKEN_KEY, memToken); } catch { /* keep in memory */ }
  return memToken;
}

/** Replace the saved token (after logging in / out). */
export function setToken(t) { memToken = t; try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* keep in memory */ } }

async function authCall(path, body) {
  try {
    const r = await fetch(`${server()}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Token': getToken() }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || 'Something went wrong.' };
  } catch { return { error: 'Cannot reach the server.' }; }
}
export const registerAccount = (username, password) => authCall('register', { username, password });
export const loginAccount = (username, password) => authCall('login', { username, password });
export async function logoutAccount() { await authCall('logout'); setToken(null); }

function apiUrl() { return `${server()}/api/profile`; }

/** Fetch the saved server profile (creating it from the local one the first time). Returns the server profile or null. */
export async function fetchServerProfile(profile) {
  try {
    const headers = { 'X-Token': getToken(), 'Content-Type': 'application/json' };
    let r = await (await fetch(apiUrl(), { headers })).json();
    if (!r.exists) r = await (await fetch(apiUrl(), { method: 'PUT', headers, body: JSON.stringify({ username: profile.username, loadout: profile.loadout }) })).json();
    return r.exists ? r : null;
  } catch { return null; }
}

/** Save name + loadout to the server (stats are never sent: only the server can change them). */
export async function pushPrefs(profile) {
  try {
    await fetch(apiUrl(), { method: 'PUT', headers: { 'X-Token': getToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ username: profile.username, loadout: profile.loadout, skin: profile.skin }) });
    return true;
  } catch { return false; }
}

export function saveProfile(profile) {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* storage blocked: keep playing */ }
}

/** The global leaderboard {total, top:[{rank,username,rating,games,wins}], you} or null when the server is unreachable. */
export async function fetchLeaderboard() {
  try {
    const r = await fetch(`${server()}/api/leaderboard`, { headers: { 'X-Token': getToken() } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
