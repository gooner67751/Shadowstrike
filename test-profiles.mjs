// Server-side profiles: store, HTTP API, and stats recorded by the server from real matches (and surviving a restart).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProfileStore, cleanUsername } from '../server/ProfileStore.js';
import { startGame } from '../server/index.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-prof-')); const file = path.join(dir, 'profiles.json');
const T1 = 'a'.repeat(32), T2 = 'b'.repeat(32);

// ---- store
{ const s = new ProfileStore(file);
  ok(ProfileStore.keyFor('short') === null && ProfileStore.keyFor('bad token with spaces!!!!!!!!!!!!') === null && ProfileStore.keyFor(undefined) === null, 'bad tokens rejected');
  const k = ProfileStore.keyFor(T1); ok(k && k !== T1 && k.length === 64, 'token is hashed');
  const { profile, created } = s.ensure(k, { username: '<b>Ace\u0000</b>' + 'x'.repeat(30), loadout: { primary: 'sniper', secondary: 'nope', utility1: 'knife', utility2: 'knife' } });
  ok(created && /^Guest\d{4}$/.test(profile.username) && profile.guest === true, 'guests get a generated Guest#### name (a client can not choose one)');
  ok(profile.loadout.primary === 'sniper' && profile.loadout.secondary === 'pistol' && profile.loadout.utility1 === 'knife' && profile.loadout.utility2 === 'frag_grenade', 'loadout validated per slot');
  ok(s.ensure(k, { username: 'Other' }).created === false && s.get(k).username === profile.username, 'ensure does not overwrite an existing profile');
  s.addStats(k, { kills: 2, xp: 20, deaths: -5, wins: NaN, damage: 150.5 });
  ok(s.get(k).stats.kills === 2 && s.get(k).stats.deaths === 0 && s.get(k).stats.wins === 0 && s.get(k).stats.damage === 150.5, 'stats only ever increase');
  const gname = s.get(k).username; s.setPrefs(k, { username: 'Ace', loadout: { primary: 'smg', secondary: 'revolver' } }); ok(s.get(k).username === gname && s.get(k).loadout.primary === 'smg', 'preferences update the loadout, never the name'); s.get(k).username = 'Ace';
  s.close(); ok(fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(T1), 'saved to disk without the raw token');
  const s2 = new ProfileStore(file); ok(s2.get(k).stats.kills === 2 && s2.get(k).username === 'Ace', 'profile survives a reload');
  fs.writeFileSync(file + '.bad', '{not json'); ok(new ProfileStore(file + '.bad').size === 0, 'corrupt file does not crash the server'); }
ok(cleanUsername('   ') === '', 'blank name -> empty (caller picks a default)');

// ---- HTTP API + WebSocket stats
let g = await startGame(0, { profileFile: file, dm: { joinWindow: 0, countdown: 0.2, roundTime: 30, endDelay: 0.5, minPlayers: 2 } });
const base = () => `http://127.0.0.1:${g.port}/api/profile`;
const call = (method, token, body) => fetch(base(), { method, headers: { ...(token ? { 'X-Token': token } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
ok((await call('GET')).status === 401 && (await call('GET', 'tiny')).status === 401, 'API needs a valid token');
ok((await (await call('GET', T2)).json()).exists === false, 'unknown token: exists=false');
let r = await (await call('PUT', T2, { username: 'Newbie', loadout: { primary: 'lmg' }, stats: { kills: 9999, xp: 99999 } })).json();
ok(r.exists && r.created && /^Guest\d{4}$/.test(r.username) && r.stats.kills === 0 && r.stats.xp === 0, 'PUT creates a profile and ignores client-sent stats');
r = await (await call('PUT', T2, { username: 'Renamed', loadout: { primary: 'smg', secondary: 'pistol' }, stats: { kills: 5 } })).json();
ok(/^Guest\d{4}$/.test(r.username) && r.username !== 'Renamed' && r.loadout.primary === 'smg' && r.stats.kills === 0, 'PUT updates the loadout only (no renaming)');
g.store.get(ProfileStore.keyFor(T2)).username = 'Renamed';
ok((await (await call('GET', T2)).json()).username === 'Renamed', 'GET returns it');
ok((await call('PUT', T2, undefined)).status === 400, 'bad JSON -> 400');
ok((await call('DELETE', T2)).status === 405, 'other methods refused');

const mk = async (name, token) => { const c = { msgs: [], ws: new WebSocket(`ws://127.0.0.1:${g.port}/ws`) }; c.ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === 'welcome') c.id = m.id; };
  await new Promise((rs) => { c.ws.onopen = rs; }); c.ws.send(JSON.stringify({ t: 'join', mode: 'deathmatch', name, token, loadout: { primary: 'assault_rifle', secondary: 'pistol' } }));
  c.of = (t) => c.msgs.filter((m) => m.t === t); c.until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(15); } return false; }; return c; };
const A = await mk('IgnoredName', T1), B = await mk('Bee', T2);   // T1 already exists as 'Ace'; T2 is 'Renamed'
await A.until(() => A.id && B.id);
ok(g.room.players.get(A.id).name === 'Ace' && g.room.players.get(B.id).name === 'Renamed', 'server uses the saved profile name, not the one sent');
ok(await A.until(() => g.room.dm.phase === 'live'), 'round live');
const pa = g.room.players.get(A.id), pb = g.room.players.get(B.id);
pa.pos = [0, 0.1, 16]; pb.pos = [0, 0.1, 6]; pa.budget = pb.budget = 6;
const d = [0, (0.1 + 1.0) - (0.1 + 1.65), -10]; const l = Math.hypot(...d); const aimDir = d.map((v) => v / l);
const send = () => A.ws.send(JSON.stringify({ t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir: aimDir, trig: true })); send(); const iv = setInterval(send, 30);
ok(await A.until(() => A.of('profile').some((m) => m.stats.wins === 1), 6000), 'A gets a profile update after winning');
clearInterval(iv);
const sa = g.store.get(ProfileStore.keyFor(T1)).stats, sb = g.store.get(ProfileStore.keyFor(T2)).stats;
ok(sa.kills === 3 && sa.wins === 1 && sa.xp === 80 && sa.damage >= 250 && sa.deaths === 0, `winner stats: ${JSON.stringify(sa)}`);
ok(sb.deaths === 1 && sb.losses === 1 && sb.kills === 0 && sb.xp === 10, `loser stats: ${JSON.stringify(sb)}`);
A.ws.close(); B.ws.close(); await sleep(100); g.stop();

// ---- restart: stats come back from disk
g = await startGame(0, { profileFile: file });
r = await (await call('GET', T1)).json(); ok(r.exists && r.stats.kills === 3 && r.stats.wins === 1 && r.username === 'Ace', 'stats survive a server restart');
g.stop();
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
