// SHADOWSTRIKE - server entry: static files + authoritative multiplayer over WebSocket (/ws).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

/** GET /api/profile (header X-Token) -> saved profile or {exists:false}.  PUT /api/profile {username, loadout} -> create/update. */
function handleProfileApi(store, req, res) {
  const key = ProfileStore.keyFor(req.headers['x-token']);
  if (!key) return json(res, 401, { error: 'bad token' });
  if (req.method === 'GET') {
    const p = store.get(key);
    return json(res, 200, p ? { exists: true, ...publicProfile(p) } : { exists: false });
  }
  if (req.method === 'PUT') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4096) { req.destroy(); } });
    req.on('end', () => {
      let m; try { m = JSON.parse(body); } catch { return json(res, 400, { error: 'bad json' }); }
      const made = store.ensure(key, m);
      if (!made) return json(res, 503, { error: 'profile storage full' });
      const p = made.created ? made.profile : store.setPrefs(key, m);     // stats are never taken from the client
      json(res, 200, { exists: true, created: made.created, ...publicProfile(p) });
    });
    return;
  }
  json(res, 405, { error: 'method not allowed' });
}

export function createServer(store = null) {
  return http.createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (urlPath === '/api/leaderboard') { if (!store) return json(res, 404, { error: 'profiles disabled' }); return json(res, 200, store.leaderboard(50, ProfileStore.keyFor(req.headers['x-token']))); }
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
import { LobbyRoom } from './LobbyRoom.js';
import { GameRoom } from './GameRoom.js';
import { loadArena } from './world.js';
import { ProfileStore, publicProfile } from './ProfileStore.js';

export const TICK = 30;

/** Starts the game server: HTTP + WebSocket (/ws) with one Deathmatch room and one Gun Game room. Returns { server, room, stop }. */
export function startGame(port = PORT, { profileFile, ...opts } = {}) {
  const arena = loadArena();
  // Saved profiles: data/profiles.json (or $PROFILE_FILE). Pass profileFile:null for memory only (tests).
  const store = new ProfileStore(profileFile === undefined ? (process.env.PROFILE_FILE || path.resolve(__dirname, '..', 'data', 'profiles.json')) : profileFile);
  const rooms = {
    deathmatch: new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, ...opts }),
    gungame: new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'gungame', store, ...opts }),
    lobby: new LobbyRoom({ store }),
  };
  const room = rooms.deathmatch;
  const server = createServer(store);
  const conns = new Set();
  attachWebSocket(server, {
    path: '/ws',
    onConnection(conn) {
      let player = null, mine = null;
      conns.add(conn);
      conn.on('message', (text) => {
        let m; try { m = JSON.parse(text); } catch { return; }
        if (!player) { if (m.t === 'join' && rooms[m.mode]) { mine = rooms[m.mode]; player = mine.join(conn, m); } return; }
        mine.message(player.id, m);
      });
      conn.on('close', () => { conns.delete(conn); if (player) mine.leave(player.id); });
    },
  });
  let last = Date.now();
  const timer = setInterval(() => { const n = Date.now(); const dt = Math.min(0.25, (n - last) / 1000); for (const r of Object.values(rooms)) r.tick(dt); last = n; }, 1000 / TICK);
  return new Promise((resolve) => server.listen(port, () => resolve({ server, room, rooms, store, port: server.address().port, stop: () => { clearInterval(timer); store.close(); for (const c of [...conns]) c.close(1001); server.close(); server.closeAllConnections?.(); } })));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const g = await startGame();
  console.log(`SHADOWSTRIKE running at http://localhost:${g.port}  (multiplayer: ws://localhost:${g.port}/ws)`);
}

process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
