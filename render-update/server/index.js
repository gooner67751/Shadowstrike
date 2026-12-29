// SHADOWSTRIKE - server entry: static files + authoritative multiplayer over WebSocket (/ws).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const SHARED_DIR = path.resolve(__dirname, '..', 'shared'); // code used by both client and server
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

// ---- accounts: POST /api/register {username, password}, /api/login, /api/logout (X-Token = current token) ----
const fails = new Map();                                   // ip -> { n, until }: slow down password guessing
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
function readJson(req, res, cb) {
  let body = '', dead = false;
  req.on('data', (d) => { body += d; if (body.length > 4096 && !dead) { dead = true; json(res, 413, { error: 'too big' }); req.destroy(); } });
  req.on('end', () => { if (dead) return; let m; try { m = JSON.parse(body); } catch { return json(res, 400, { error: 'bad json' }); } cb(m && typeof m === 'object' ? m : {}); });
}
function handleAuthApi(store, urlPath, req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
  if (urlPath === '/api/logout') { store.logout(req.headers['x-token']); return json(res, 200, { ok: true }); }
  const ip = ipOf(req), f = fails.get(ip);
  if (f && f.n >= 8 && Date.now() < f.until) return json(res, 429, { error: 'Too many attempts. Wait a minute and try again.' });
  readJson(req, res, async (m) => {
    try {
      const r = urlPath === '/api/register' ? await store.register(m.username, m.password, req.headers['x-token']) : await store.login(m.username, m.password);
      if (r.error) {
        const e = fails.get(ip) || { n: 0, until: 0 }; e.n = Date.now() < e.until || e.n < 8 ? e.n + 1 : 1; e.until = Date.now() + 60000; fails.set(ip, e);
        return json(res, urlPath === '/api/login' ? 401 : 400, { error: r.error });
      }
      fails.delete(ip);
      json(res, 200, { ok: true, token: r.token, ...publicProfile(r.profile, store, store.keyOf(r.token)), exists: true });
    } catch (e) { console.error('[auth]', e.message); json(res, 500, { error: 'server error' }); }
  });
}

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

/** GET /api/profile (header X-Token) -> saved profile or {exists:false}.  PUT /api/profile {username, loadout} -> create/update. */
function handleProfileApi(store, req, res) {
  const key = store.keyOf(req.headers['x-token']);
  if (!key) return json(res, 401, { error: 'bad token' });
  if (req.method === 'GET') {
    const p = store.get(key);
    return json(res, 200, p ? { exists: true, ...publicProfile(p, store, key) } : { exists: false });
  }
  if (req.method === 'PUT') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4096) { req.destroy(); } });
    req.on('end', () => {
      let m; try { m = JSON.parse(body); } catch { return json(res, 400, { error: 'bad json' }); }
      const made = store.ensure(key, m);
      if (!made) return json(res, 503, { error: 'profile storage full' });
      const p = made.created ? made.profile : store.setPrefs(key, m);     // stats are never taken from the client
      json(res, 200, { exists: true, created: made.created, ...publicProfile(p, store, key) });
    });
    return;
  }
  json(res, 405, { error: 'method not allowed' });
}

// ---- GET /api/party?code=ABCDE -> { mode, size, max } so the client knows which kind of match a code opens ----
const lookups = new Map();                                   // ip -> { n, reset }: stop people guessing codes
function handlePartyApi(req, res, q, partyLookup) {
  const ip = ipOf(req), now = Date.now(); let e = lookups.get(ip);
  if (!e || now > e.reset) { e = { n: 0, reset: now + 60000 }; lookups.set(ip, e); }
  if (++e.n > 40) return json(res, 429, { error: 'too many tries, wait a minute' });
  const info = partyLookup(String(q.get('code') || ''));
  if (!info) return json(res, 404, { error: 'no party with that code' });
  json(res, 200, info);
}

export function createServer(store = null, transport = null, partyLookup = null) {
  return http.createServer((req, res) => {
    try {
      // let the game page hosted elsewhere (github.io) call this server
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT', 'Access-Control-Allow-Headers': 'Content-Type, X-Token', 'Access-Control-Max-Age': '86400' }).end(); return; }
      const url = new URL(req.url, 'http://x'), urlPath = decodeURIComponent(url.pathname);
      if (transport && transport.handle(req, res, urlPath, url.searchParams)) return;
      if (urlPath === '/api/register' || urlPath === '/api/login' || urlPath === '/api/logout') { if (!store) return json(res, 404, { error: 'accounts disabled' }); return handleAuthApi(store, urlPath, req, res); }
      if (urlPath === '/api/health') return json(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
      if (urlPath === '/api/party') { if (!partyLookup) return json(res, 404, { error: 'parties disabled' }); return handlePartyApi(req, res, url.searchParams, partyLookup); }
      if (urlPath === '/api/leaderboard') { if (!store) return json(res, 404, { error: 'profiles disabled' }); return json(res, 200, store.leaderboard(50, store.keyOf(req.headers['x-token']))); }
      if (urlPath === '/api/profile') { if (!store) return json(res, 404, { error: 'profiles disabled' }); return handleProfileApi(store, req, res); }
      // /shared/* is served from the shared folder, everything else from /public.
      const isShared = urlPath.startsWith('/shared/');
      const root = isShared ? SHARED_DIR : PUBLIC_DIR;
      let filePath = path.normalize(path.join(root, isShared ? urlPath.slice('/shared'.length) : urlPath));

      // Block path traversal outside the served root.
      if (!filePath.startsWith(root)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
          return;
        }
        const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        res.end(data);
      });
    } catch (e) {
      res.writeHead(400).end('Bad request');
    }
  });
}

import { attachWebSocket } from './ws.js';
import { createPollTransport } from './httpTransport.js';
import { LobbyRoom } from './LobbyRoom.js';
import { GameRoom, JOIN_WINDOW } from './GameRoom.js';
import { loadArena } from './world.js';
import { ProfileStore, publicProfile } from './ProfileStore.js';

export const TICK = 30;

/** Starts the game server: HTTP + WebSocket (/ws) with one Deathmatch room and one Gun Game room. Returns { server, room, stop }. */
export function startGame(port = PORT, { profileFile, ...opts } = {}) {
  const arena = loadArena();
  // Saved profiles: data/profiles.json (or $PROFILE_FILE). Pass profileFile:null for memory only (tests).
  const store = new ProfileStore(profileFile === undefined ? (process.env.PROFILE_FILE || path.resolve(__dirname, '..', 'data', 'profiles.json')) : profileFile);
  const rooms = {
    deathmatch: new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, ...opts, dm: { joinWindow: JOIN_WINDOW, ...opts.dm } }),
    gungame: new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'gungame', store, ...opts, dm: { joinWindow: JOIN_WINDOW, ...opts.dm } }),
    lobby: new LobbyRoom({ store }),
  };
  const room = rooms.deathmatch;
  // Private parties: a room made on demand with a short code, removed 30 s after the last player leaves.
  const parties = new Map();                                  // CODE -> { room, emptySince }
  const MAX_PARTIES = 30, CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 5; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!parties.has(c)) return c; } };
  const partyLookup = (code) => { const e = parties.get(code.trim().toUpperCase()); return e ? { mode: e.room.mode, size: e.room.size, max: e.room.cfg.maxPlayers } : null; };
  const openParty = (mode) => {
    if (parties.size >= MAX_PARTIES) return null;
    const code = newCode();
    const room = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode, store, ...opts, party: code, dm: { joinWindow: JOIN_WINDOW, ...opts.dm } });
    parties.set(code, { room, emptySince: null }); return room;
  };
  const conns = new Set();
  // One connection handler for both transports: a WebSocket, or the plain-HTTPS fallback for networks that block WebSockets.
  const onConnection = (conn) => {
    let player = null, mine = null;
    conns.add(conn);
    conn.on('message', (text) => {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!player) {
        if (m.t !== 'join') return;
        if (m.party) {                                                       // private party: 'new' hosts one, a code joins one
          if (m.party === 'new') {
            if (m.mode !== 'deathmatch' && m.mode !== 'gungame') return;
            mine = openParty(m.mode); if (!mine) { conn.send(JSON.stringify({ t: 'busy' })); conn.close?.(1000); return; }
          } else {
            const e = parties.get(String(m.party).trim().toUpperCase());
            if (!e) { conn.send(JSON.stringify({ t: 'noparty' })); conn.close?.(1000); return; }
            mine = e.room;
          }
          player = mine.join(conn, m); if (!player) mine = null; return;
        }
        if (rooms[m.mode]) { mine = rooms[m.mode]; player = mine.join(conn, m); }
        return;
      }
      mine.message(player.id, m);
    });
    conn.on('close', () => { conns.delete(conn); if (player) mine.leave(player.id); });
  };
  const transport = createPollTransport(onConnection);
  const server = createServer(store, transport, partyLookup);
  attachWebSocket(server, { path: '/ws', onConnection });
  let last = Date.now();
  const timer = setInterval(() => { const n = Date.now(); const dt = Math.min(0.25, (n - last) / 1000); for (const r of Object.values(rooms)) r.tick(dt); for (const [c, e] of parties) { e.room.tick(dt); if (e.room.size > 0) e.emptySince = null; else if (e.emptySince === null) e.emptySince = n; else if (n - e.emptySince > 30000) parties.delete(c); } last = n; }, 1000 / TICK);
  const bye = () => { try { store.close(); } catch {} process.exit(0); };   // Render sends SIGTERM on redeploy: save first
  if (profileFile === undefined) { process.once('SIGTERM', bye); process.once('SIGINT', bye); }
  return new Promise((resolve) => server.listen(port, () => resolve({ server, room, rooms, store, port: server.address().port, parties, stop: () => { clearInterval(timer); transport.stop(); store.close(); for (const c of [...conns]) c.close(1001); server.close(); server.closeAllConnections?.(); } })));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const g = await startGame();
  console.log(`SHADOWSTRIKE running at http://localhost:${g.port}  (multiplayer: ws://localhost:${g.port}/ws)`);
}

process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
