// Online Gun Game + "first to 3 wins ends the match", against the real server.
import { startGame } from '../server/index.js';
import { GG_LADDER } from '../shared/modes/GunGame.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const g = await startGame(0, { profileFile: null, dm: { joinWindow: 0, countdown: 0.2, endDelay: 0.5, winsToWin: 2 } });   // 2 wins keeps the test short
const room = g.rooms.gungame;
const mk = async (name) => {
  const c = { name, msgs: [], ws: new WebSocket(`ws://127.0.0.1:${g.port}/ws`), closed: false };
  c.ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === 'welcome') c.id = m.id; };
  c.ws.onclose = () => { c.closed = true; };
  await new Promise((r) => { c.ws.onopen = r; });
  c.ws.send(JSON.stringify({ t: 'join', mode: 'gungame', name }));
  c.of = (t) => c.msgs.filter((m) => m.t === t); c.evs = (t) => c.of('ev').map((m) => m.e).filter((e) => e.type === t);
  c.until = async (fn, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(15); } return false; };
  return c;
};
const [a, b, c] = [await mk('A'), await mk('B'), await mk('C')];
ok(await a.until(() => a.of('spawn').length && c.of('spawn').length), 'gun game: 3 players -> everyone spawns');
ok(a.of('welcome')[0].mode === 'gungame', 'welcome names the mode');
const spawnA = a.of('spawn')[0]; ok(spawnA.loadout.primary === GG_LADDER[0] && spawnA.loadout.secondary === null, 'level 1 weapon, no secondary');
ok(await a.until(() => a.msgs.at(-1).state?.phase === 'live'), 'goes live after the countdown');

const pa = room.players.get(a.id), pb = room.players.get(b.id), pc = room.players.get(c.id);
const aim = (from, to) => { const d = [to[0] - from[0], to[1] + 1.0 - (from[1] + 1.65), to[2] - from[2]]; const l = Math.hypot(...d); return d.map((v) => v / l); };
const put = (p, x, z) => { p.pos = [x, 0.1, z]; p.budget = 6; };
const shootUntil = async (shooter, victim, cond, ms = 4000) => {
  const dir = aim(shooter.pos, victim.pos);
  const send = () => shooter.client.ws.send(JSON.stringify({ t: 'in', x: shooter.pos[0], y: 0.1, z: shooter.pos[2], yaw: 0, pitch: 0, dir, trig: true }));
  send(); const iv = setInterval(send, 30);
  const r = await shooter.client.until(cond, ms); clearInterval(iv);
  shooter.client.ws.send(JSON.stringify({ t: 'in', x: shooter.pos[0], y: 0.1, z: shooter.pos[2], yaw: 0, pitch: 0, dir, trig: false }));
  return r;
};
pa.client = a; pb.client = b; pc.client = c;
// keep the others out of the line of fire
put(pc, -16.5, 0);
put(pa, 0, 16); put(pb, 0, 6);
ok(await shootUntil(pa, pb, () => a.evs('elimination').length > 0), 'A kills B');
const el = a.evs('elimination')[0];
ok(el.killerLevel === 1 && el.victimLevel === 0, 'kill: A to level 2, B stays level 1');
ok(await a.until(() => a.of('weapon').length > 0) && a.of('weapon')[0].id === GG_LADDER[1], 'server hands A the next weapon');
ok(room.players.get(a.id).slots[1].def.id === GG_LADDER[1] && room.players.get(a.id).slots[1].mag === room.players.get(a.id).slots[1].def.mag, 'new weapon is full');
ok(!pb.alive && await b.until(() => pb.alive, 4500), 'B respawns after about 3 s (Gun Game has no spectating)');
await a.until(() => a.msgs.filter((m) => m.t === 'snap').at(-1)?.state.level === 1, 2000);
const st = a.msgs.filter((m) => m.t === 'snap').at(-1).state;
ok(st.level === 1 && st.weapon === GG_LADDER[1] && st.nextWeapon === GG_LADDER[2], 'snapshot carries my level / weapon / next weapon');

// win the ladder twice -> series (first to 2 wins here) ends, everyone is sent to the lobby
const lastLevel = (n) => { room.dm.players.get(a.id).level = GG_LADDER.length - 1; put(pa, 0, 16); put(pb, 0, 6); pb.alive = true; pb.hp = 250; };
await b.until(() => pb.alive, 4500); lastLevel(); room.players.get(a.id).slots[1] = room.players.get(a.id).slots[1];
ok(await shootUntil(pa, pb, () => a.evs('matchEnd').length > 0, 6000), 'a kill with the last weapon wins the ladder');
ok(!a.evs('seriesEnd').length, 'one win does not end the series');
ok(await a.until(() => a.msgs.at(-1).state?.phase === 'live' && room.dm.match === 2, 4000), 'next match starts');
await sleep(100); lastLevel();
ok(await shootUntil(pa, pb, () => a.evs('seriesEnd').length > 0, 6000), 'second ladder win ends the series');
ok(await a.until(() => a.of('matchover').length > 0 && a.evs('seriesOver').length > 0, 3000), 'server announces the match is over');
ok(await a.until(() => a.closed && b.closed && c.closed, 2000), 'all connections closed -> everyone back to the lobby');
ok(room.size === 0 && room.dm.phase === 'waiting', 'room reset for the next group');
g.stop();
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
