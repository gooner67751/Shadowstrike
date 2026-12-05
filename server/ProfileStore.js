// Server-side player profiles (username, loadout, lifetime stats), saved to a JSON file.
// Identity: each browser keeps a random secret token. The server stores only its SHA-256 hash.
// (There are no passwords or accounts: whoever holds the token owns the profile.)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validForSlot, DEFAULT_LOADOUT } from '../shared/weapons.js';
import { START_RATING, MIN_RATING } from '../shared/rating.js';

export const STAT_KEYS = ['kills', 'deaths', 'wins', 'losses', 'damage', 'playtime', 'xp'];
const MAX_PROFILES = 20000;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function cleanUsername(n) {
  const s = String(n ?? '').replace(/[^\x20-\x7e]/g, '').replace(/[<>&"]/g, '').trim().slice(0, 16);
  return s;
}
export function cleanLoadout(lo = {}) {
  lo = lo && typeof lo === 'object' ? lo : {};
  return {
    primary: validForSlot('primary', lo.primary) ? lo.primary : DEFAULT_LOADOUT.primary,
    secondary: validForSlot('secondary', lo.secondary) ? lo.secondary : DEFAULT_LOADOUT.secondary,
    utility1: validForSlot('utility1', lo.utility1) ? lo.utility1 : DEFAULT_LOADOUT.utility1,
    utility2: validForSlot('utility2', lo.utility2) ? lo.utility2 : DEFAULT_LOADOUT.utility2,
  };
}

export class ProfileStore {
  /** @param {string|null} file  JSON file path (null = memory only, for tests) */
  constructor(file = null) {
    this.file = file; this.map = new Map(); this.dirty = false; this.timer = null;
    if (file && fs.existsSync(file)) {
      try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) this.map.set(k, this._clean(v)); }
      catch (e) { console.error('[profiles] could not read', file, e.message); }
    }
  }

  static keyFor(token) { return typeof token === 'string' && TOKEN_RE.test(token) ? crypto.createHash('sha256').update(token).digest('hex') : null; }

  _clean(v) {
    const stats = {}; for (const k of STAT_KEYS) stats[k] = Number.isFinite(v?.stats?.[k]) && v.stats[k] >= 0 ? v.stats[k] : 0;
    const rating = Number.isFinite(v?.rating) ? Math.max(MIN_RATING, Math.round(v.rating)) : START_RATING;
    const games = Number.isFinite(v?.games) && v.games > 0 ? Math.floor(v.games) : 0;
    return { username: cleanUsername(v?.username) || 'Player', loadout: cleanLoadout(v?.loadout), stats, rating, games, created: v?.created || Date.now() };
  }

  get size() { return this.map.size; }
  /** The stored profile for a token key, or null. */
  get(key) { return key ? this.map.get(key) ?? null : null; }

  /** Get-or-create. Returns { profile, created }. New profiles start with the client's name/loadout. */
  ensure(key, prefs = {}) {
    if (!key) return null;
    let p = this.map.get(key), created = false;
    if (!p) {
      if (this.map.size >= MAX_PROFILES) return null;
      p = this._clean({ username: prefs.username, loadout: prefs.loadout });
      this.map.set(key, p); created = true; this._touch();
    }
    return { profile: p, created };
  }

  setPrefs(key, prefs) {
    const p = this.map.get(key); if (!p) return null;
    const name = cleanUsername(prefs.username); if (name) p.username = name;
    if (prefs.loadout) p.loadout = cleanLoadout(prefs.loadout);
    this._touch(); return p;
  }

  /** Add to lifetime stats (only the server calls this; clients can never set stats). */
  addStats(key, delta) {
    const p = this.map.get(key); if (!p) return null;
    for (const k of STAT_KEYS) if (Number.isFinite(delta[k]) && delta[k] > 0) p.stats[k] += delta[k];
    this._touch(); return p.stats;
  }

  /** Record a rated match result (only the server calls this). */
  applyRating(key, newRating) {
    const p = this.map.get(key); if (!p) return null;
    p.rating = Math.max(MIN_RATING, Math.round(newRating)); p.games += 1;
    this._touch(); return { rating: p.rating, games: p.games };
  }

  /** Global leaderboard: everyone with at least one rated game, best rating first. */
  leaderboard(limit = 50, myKey = null) {
    const rows = [...this.map.entries()].filter(([, p]) => p.games > 0)
      .sort((a, b) => b[1].rating - a[1].rating || b[1].games - a[1].games || a[1].username.localeCompare(b[1].username));
    const row = ([k, p], i) => ({ rank: i + 1, username: p.username, rating: p.rating, games: p.games, wins: p.stats.wins, ...(k === myKey ? { you: true } : {}) });
    const top = rows.slice(0, limit).map(row);
    const mi = myKey ? rows.findIndex(([k]) => k === myKey) : -1;
    return { total: rows.length, top, you: mi >= 0 ? row(rows[mi], mi) : null };
  }

  _touch() { this.dirty = true; if (this.file && !this.timer) { this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 3000); this.timer.unref?.(); } }

  flush() {
    if (!this.file || !this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.map)));
      fs.renameSync(tmp, this.file); this.dirty = false;
    } catch (e) { console.error('[profiles] save failed:', e.message); }
  }

  close() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.flush(); }
}

export function publicProfile(p) { return { username: p.username, loadout: p.loadout, stats: p.stats, rating: p.rating, games: p.games }; }
