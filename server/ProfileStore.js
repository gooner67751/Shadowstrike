// Server-side player profiles (username, loadout, lifetime stats), saved to a JSON file.
// Identity: each browser keeps a random secret token. The server stores only its SHA-256 hash.
// (There are no passwords or accounts: whoever holds the token owns the profile.)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validForSlot, DEFAULT_LOADOUT } from '../shared/weapons.js';
import { START_RATING, MIN_RATING } from '../shared/rating.js';
import { isProfane } from './filter.js';
import { ACHIEVEMENTS, usableSkin, tagsFor, isSkinId } from '../shared/cosmetics.js';

// DEV_USERS = comma separated usernames that get the [DEV] tag. OG_UNTIL = accounts created before this date get [OG].
const devUsers = () => new Set((process.env.DEV_USERS ?? 'Developer').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const ogUntil = () => { const t = Date.parse(process.env.OG_UNTIL || '2027-02-01'); return Number.isFinite(t) ? t : Date.parse('2027-02-01'); };

export const STAT_KEYS = ['kills', 'deaths', 'wins', 'losses', 'damage', 'playtime', 'xp'];
const MAX_PROFILES = 20000;
const MAX_SESSIONS = 8, SESSION_DAYS = 90;
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const PASSWORD_MIN = 6, PASSWORD_MAX = 72;
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
const guestName = () => 'Guest' + Math.floor(1000 + Math.random() * 9000);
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
    this.file = file; this.map = new Map(); this.accounts = new Map(); this.sessions = new Map(); this.dirty = false; this.timer = null;
    if (file && fs.existsSync(file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        const profiles = raw.v === 2 ? raw.profiles : raw;                       // v1 files were just { key: profile }
        for (const [k, v] of Object.entries(profiles || {})) this.map.set(k, this._clean(v));
        for (const [k, v] of Object.entries(raw.accounts || {})) if (v?.profileKey && this.map.has(v.profileKey) && v.salt && v.hash) this.accounts.set(k, v);
        const now = Date.now();
        for (const [k, v] of Object.entries(raw.sessions || {})) if (this.map.has(v?.key) && now - (v.t || 0) < SESSION_DAYS * 864e5) this.sessions.set(k, v);
      } catch (e) { console.error('[profiles] could not read', file, e.message); }
    }
  }

  static keyFor(token) { return typeof token === 'string' && TOKEN_RE.test(token) ? crypto.createHash('sha256').update(token).digest('hex') : null; }

  _clean(v) {
    const stats = {}; for (const k of STAT_KEYS) stats[k] = Number.isFinite(v?.stats?.[k]) && v.stats[k] >= 0 ? v.stats[k] : 0;
    const rating = Number.isFinite(v?.rating) ? Math.max(MIN_RATING, Math.round(v.rating)) : START_RATING;
    const games = Number.isFinite(v?.games) && v.games > 0 ? Math.floor(v.games) : 0;
    const peak = Number.isFinite(v?.peak) ? Math.max(rating, Math.round(v.peak)) : rating;
    const ach = {}; if (v?.ach && typeof v.ach === 'object') for (const k of Object.keys(ACHIEVEMENTS)) if (v.ach[k]) ach[k] = Number(v.ach[k]) || Date.now();
    return { username: cleanUsername(v?.username) || 'Player', loadout: cleanLoadout(v?.loadout), stats, rating, peak, games, ach, skin: isSkinId(v?.skin) ? v.skin : 'default', guest: v?.guest !== false, created: v?.created || Date.now() };
  }

  /** The profile key a token belongs to: a logged-in session maps to its account's profile, anything else is a guest profile. */
  keyOf(token) {
    const h = ProfileStore.keyFor(token); if (!h) return null;
    const s = this.sessions.get(h); if (s) { s.t = Date.now(); return s.key; }
    return h;
  }

  static validUsername(n) { return typeof n === 'string' && USERNAME_RE.test(n) && !/^guest/i.test(n); }
  static validPassword(p) { return typeof p === 'string' && p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX; }

  _newSession(profileKey) {
    const token = crypto.randomBytes(24).toString('hex');
    this.sessions.set(ProfileStore.keyFor(token), { key: profileKey, t: Date.now() });
    const mine = [...this.sessions.entries()].filter(([, v]) => v.key === profileKey).sort((a, b) => a[1].t - b[1].t);
    while (mine.length > MAX_SESSIONS) this.sessions.delete(mine.shift()[0]);   // oldest devices are logged out
    this._touch(); return token;
  }

  /** Create an account. If `guestToken` belongs to a guest profile, its stats / loadout / rating move into the account. */
  async register(username, password, guestToken = null) {
    username = typeof username === 'string' ? username.trim() : username;
    if (!ProfileStore.validUsername(username)) return { error: 'Username: 3-16 letters, numbers or _ (cannot start with "Guest").' };
    if (!ProfileStore.validPassword(password)) return { error: `Password: ${PASSWORD_MIN}-${PASSWORD_MAX} characters.` };
    if (isProfane(username)) return { error: 'Please choose a different username.' };
    const lname = username.toLowerCase();
    if (this.accounts.has(lname)) return { error: 'That username is taken.' };
    if (this.map.size >= MAX_PROFILES) return { error: 'The server is full.' };
    const salt = crypto.randomBytes(16), hash = await scrypt(password, salt);
    if (this.accounts.has(lname)) return { error: 'That username is taken.' };          // someone registered it while we were hashing
    const gk = ProfileStore.keyFor(guestToken), guest = gk && !this.sessions.has(gk) ? this.map.get(gk) : null;
    const profileKey = crypto.randomBytes(16).toString('hex');
    const base = guest ? { ...guest, loadout: guest.loadout, stats: guest.stats } : {};
    const prof = this._clean({ ...base, username, guest: false });
    this.map.set(profileKey, prof);
    if (guest) this.map.delete(gk);
    this.accounts.set(lname, { username, profileKey, salt: salt.toString('hex'), hash: hash.toString('hex'), created: Date.now() });
    const token = this._newSession(profileKey);
    this.flush();                                                                       // new accounts hit the disk at once, not after the 3 s debounce
    return { token, profile: prof };
  }

  async login(username, password) {
    username = typeof username === 'string' ? username.trim() : '';
    const acc = username ? this.accounts.get(username.toLowerCase()) : null;
    const salt = acc ? Buffer.from(acc.salt, 'hex') : crypto.randomBytes(16);       // same work whether or not the name exists
    const pw = typeof password === 'string' ? password : '';
    const check = async (p) => { const h = await scrypt(p.slice(0, PASSWORD_MAX), salt); return !!acc && crypto.timingSafeEqual(h, Buffer.from(acc.hash, 'hex')); };
    let good = await check(pw);
    if (!good && pw !== pw.trim()) good = await check(pw.trim());                   // stray space added by autofill / phone keyboards
    if (!good) return { error: 'Wrong username or password.' };
    return { token: this._newSession(acc.profileKey), profile: this.map.get(acc.profileKey) };
  }

  logout(token) { const h = ProfileStore.keyFor(token); if (h && this.sessions.delete(h)) this._touch(); }

  get size() { return this.map.size; }
  /** The stored profile for a token key, or null. */
  get(key) { return key ? this.map.get(key) ?? null : null; }

  /** Get-or-create. Returns { profile, created }. New profiles start with the client's name/loadout. */
  ensure(key, prefs = {}) {
    if (!key) return null;
    let p = this.map.get(key), created = false;
    if (!p) {
      if (this.map.size >= MAX_PROFILES) return null;
      p = this._clean({ username: guestName(), loadout: prefs.loadout, guest: true });
      this.map.set(key, p); created = true; this._touch();
    }
    return { profile: p, created };
  }

  setPrefs(key, prefs) {
    const p = this.map.get(key); if (!p) return null;
    if (prefs.loadout) p.loadout = cleanLoadout(prefs.loadout);
    if (prefs.skin !== undefined) p.skin = usableSkin(prefs.skin, p);                      // you can only wear a skin you own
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
    p.rating = Math.max(MIN_RATING, Math.round(newRating)); p.games += 1; p.peak = Math.max(p.peak || 0, p.rating);
    this._touch(); return { rating: p.rating, games: p.games, peak: p.peak };
  }

  /** Award an achievement once. Returns true the first time. */
  award(key, id) {
    const p = this.map.get(key); if (!p || !ACHIEVEMENTS[id] || p.ach[id]) return false;
    p.ach[id] = Date.now(); this._touch(); return true;
  }

  /** Is this the developer's account? (a real account whose username is in DEV_USERS, default "Developer") */
  isDev(key) { const p = this.map.get(key); return !!p && !p.guest && devUsers().has(p.username.toLowerCase()); }

  /** The tags a profile wears (DEV / rating / GHOST / OG), and the skin it will actually wear. */
  cosmetics(key) {
    const p = this.map.get(key); if (!p) return { tags: [], skin: 'default' };
    const dev = this.isDev(key);
    const og = !p.guest && p.created < ogUntil();
    return { tags: tagsFor(p, { dev, og }), skin: usableSkin(p.skin, p) };
  }

  /** Global leaderboard: everyone with at least one rated game, best rating first. */
  leaderboard(limit = 50, myKey = null) {
    const rows = [...this.map.entries()].filter(([, p]) => p.games > 0 && !p.guest)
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
      fs.writeFileSync(tmp, JSON.stringify({ v: 2, profiles: Object.fromEntries(this.map), accounts: Object.fromEntries(this.accounts), sessions: Object.fromEntries(this.sessions) }));
      fs.renameSync(tmp, this.file); this.dirty = false;
    } catch (e) { console.error('[profiles] save failed:', e.message); }
  }

  close() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.flush(); }
}

export function publicProfile(p, store = null, key = null) {
  const c = store && key ? store.cosmetics(key) : { tags: [], skin: usableSkin(p.skin, p) };
  return { username: p.username, loadout: p.loadout, stats: p.stats, rating: p.rating, peak: p.peak, games: p.games, guest: !!p.guest, ach: p.ach || {}, skin: c.skin, tags: c.tags };
}
