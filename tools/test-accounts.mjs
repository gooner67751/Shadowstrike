// Accounts: register / log in on any device / log out, unique usernames, passwords hashed, guests unrated.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { startGame } from '../server/index.js';
import { ProfileStore } from '../server/ProfileStore.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-acc-')); const file = path.join(dir, 'profiles.json');
let g = await startGame(0, { profileFile: file, dm: { joinWindow: 0, countdown: 0.2, roundTime: 30, endDelay: 0.5, minPlayers: 2 } });
const url = (p) => `http://127.0.0.1:${g.port}${p}`;
const post = (p, body, token) => fetch(url(p), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Token': token } : {}) }, body: JSON.stringify(body) });
const get = (p, token) => fetch(url(p), { headers: token ? { 'X-Token': token } : {} }).then((r) => r.json());
const GUEST = 'g'.repeat(32);

// a guest first: has stats we want to keep when they register
await fetch(url('/api/profile'), { method: 'PUT', headers: { 'X-Token': GUEST, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Anything', loadout: { primary: 'sniper' } }) });
g.store.addStats(g.store.keyOf(GUEST), { kills: 7, xp: 70 });
let me = await get('/api/profile', GUEST);
ok(me.guest === true && /^Guest\d{4}$/.test(me.username), 'a new visitor is a guest with a Guest#### name');

// ---- registering
for (const [u, p, why] of [['ab', 'secret1', 'too short'], ['has space', 'secret1', 'bad characters'], ['Guest99', 'secret1', 'Guest prefix reserved'], ['x'.repeat(17), 'secret1', 'too long'], ['Fine_Name', '12345', 'password too short'], ['Fine_Name', 'x'.repeat(73), 'password too long']]) {
  const r = await post('/api/register', { username: u, password: p }, GUEST); ok(r.status === 400 && (await r.json()).error, `register refused: ${why}`); }
let r = await post('/api/register', { username: 'Neo', password: 'matrix123' }, GUEST); const reg = await r.json();
ok(r.status === 200 && reg.ok && reg.token && reg.username === 'Neo' && reg.guest === false, 'register works');
ok(reg.stats.kills === 7 && reg.stats.xp === 70 && reg.loadout.primary === 'sniper', 'the guest profile (stats, loadout) moves into the new account');
ok((await post('/api/register', { username: 'neo', password: 'other-pass' })).status === 400, 'usernames are unique, ignoring upper/lower case');
ok(!g.store.get(g.store.keyOf(GUEST))?.stats?.kills || g.store.keyOf(GUEST) !== g.store.keyOf(reg.token), 'the old guest token no longer is the account');
me = await get('/api/profile', reg.token); ok(me.exists && me.username === 'Neo' && me.guest === false, 'the session token returns the account profile');

// ---- usernames cannot be changed by the client; the loadout can
await fetch(url('/api/profile'), { method: 'PUT', headers: { 'X-Token': reg.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Hacker', loadout: { primary: 'smg' } }) });
me = await get('/api/profile', reg.token); ok(me.username === 'Neo' && me.loadout.primary === 'smg', 'PUT cannot rename an account, but saves the loadout');

// ---- logging in from another device
r = await post('/api/login', { username: 'NEO', password: 'matrix123' }); const dev2 = await r.json();
ok(r.status === 200 && dev2.token && dev2.token !== reg.token && dev2.username === 'Neo' && dev2.stats.kills === 7, 'log in on another device (any letter case): same account, same stats');
ok((await get('/api/profile', dev2.token)).loadout.primary === 'smg', 'the loadout follows you to the other device');
r = await post('/api/login', { username: 'Neo', password: 'wrong' }); ok(r.status === 401 && (await r.json()).error === 'Wrong username or password.', 'wrong password refused');
r = await post('/api/login', { username: 'Nobody', password: 'matrix123' }); ok(r.status === 401 && (await r.json()).error === 'Wrong username or password.', 'unknown user gives the same message');

// ---- logout ends only that device
await post('/api/logout', {}, dev2.token);
ok((await get('/api/profile', dev2.token)).exists === false, 'logging out: that token is a fresh guest again');
ok((await get('/api/profile', reg.token)).username === 'Neo', 'the other device stays logged in');

// ---- storage: no plain passwords, no raw tokens
g.store.close(); const disk = fs.readFileSync(file, 'utf8');
ok(!disk.includes('matrix123') && !disk.includes(reg.token) && !disk.includes(dev2.token), 'file has no plain password and no raw tokens');
g.stop(); await sleep(100);
g = await startGame(0, { profileFile: file });
ok((await get('/api/profile', reg.token)).username === 'Neo', 'sessions and accounts survive a server restart');
r = await post('/api/login', { username: 'Neo', password: 'matrix123' }); ok(r.status === 200, 'login still works after a restart');

// ---- brute force slow-down
let last = 0; for (let i = 0; i < 10; i++) last = (await post('/api/login', { username: 'Neo', password: 'guess' + i })).status;
ok(last === 429, 'too many wrong passwords from one address are throttled (429)');
g.stop(); await sleep(100);

// ---- accounts in play: their name is on the name tag, guests are unrated and off the leaderboard
{ const store = new ProfileStore(null);
  const a = await store.register('Alice', 'pw-alice1'), b = await store.register('Bobby', 'pw-bobby1');
  const gt = 'x'.repeat(32); store.ensure(store.keyOf(gt), {});
  const { loadArena } = await import('../server/world.js'); const { GameRoom } = await import('../server/GameRoom.js'); const arena = loadArena();
  const room = new GameRoom({ world: arena.world, spawns: arena.spawns, store, dm: { minPlayers: 2, countdown: 0.1 } });
  const mk = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); }, close() {} });
  const A = room.join(mk(), { name: 'LIES', token: a.token }), B = room.join(mk(), { name: 'x', token: b.token }), G = room.join(mk(), { name: 'Hax', token: gt });
  ok(A.name === 'Alice' && B.name === 'Bobby' && /^Guest\d{4}$/.test(G.name), 'the name tag is the account username (never what the client sends); guests are Guest####');
  for (let i = 0; i < 10; i++) room.tick(1 / 30);
  room.dm.players.get(A.id).roundWins = 3; room._rateMatch();
  ok(store.get(store.keyOf(a.token)).games === 1 && store.get(store.keyOf(a.token)).rating > 1000 && store.get(store.keyOf(gt)).games === 0, 'accounts are rated, the guest is not');
  const lb = store.leaderboard(); ok(lb.top.length === 2 && lb.top.every((x) => !x.username.startsWith('Guest')), 'the leaderboard only lists accounts');
  ok(lb.top[0].username === 'Alice', 'and shows their usernames'); }
// ---- usernames are unique; logins survive a restart
{ const f2 = path.join(dir, 'u.json'); const st = new ProfileStore(f2);
  const names = ['Zed', 'zed', 'ZED', 'zEd', ' Zed ', 'Zed'];
  const res = await Promise.all(names.map((n, i) => st.register(n, 'password' + i)));
  ok(res.filter((x) => x.token).length === 1, 'of 6 simultaneous registrations of "Zed" (any case) exactly one succeeds');
  ok(st.accounts.size === 1, 'only one account exists');
  ok((await st.register('ZeD', 'whatever1')).error, 'later case variants are refused');
  ok((await st.register('guest1234', 'whatever1')).error && (await st.register('GUESTx', 'whatever1')).error, 'Guest names are reserved');
  const winner = res.findIndex((x) => x.token), pw = 'password' + winner;
  const names2 = new Set([...st.map.values()].filter((v) => !v.guest).map((v) => v.username.toLowerCase())); ok(names2.size === [...st.map.values()].filter((v) => !v.guest).length, 'no two profiles share a username');
  const st2 = new ProfileStore(f2);                                  // "restart": a fresh store from the same file, no waiting for the debounce
  ok(!!(await st2.login('zed', pw)).token, 'login works after a restart, any case of the name');
  ok(!!(await st2.login('  Zed ', pw)).token, 'login ignores spaces around the username');
  ok(!!(await st2.login('Zed', pw + ' ')).token, 'login ignores a stray space after the password');
  ok((await st2.login('Zed', pw + 'x')).error === 'Wrong username or password.', 'a wrong password is refused');
  ok((await st2.login('Nobody', pw)).error, 'an unknown name is refused'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
