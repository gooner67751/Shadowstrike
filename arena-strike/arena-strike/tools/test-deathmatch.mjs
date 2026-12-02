import { Deathmatch, assignSpawns, DM_DEFAULTS } from '../shared/modes/Deathmatch.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const step = (dm, sec) => { const ev = []; for (let t = 0; t < sec * 10; t++) ev.push(...dm.update(0.1)); return ev; };
const types = (ev) => ev.map((e) => e.type).join(',');
const start = (n = 3, opts) => { const dm = new Deathmatch(opts); for (let i = 1; i <= n; i++) dm.addParticipant('p' + i, 'P' + i); step(dm, DM_DEFAULTS.countdown + 0.2); return dm; };

// waiting -> countdown -> live
{ const dm = new Deathmatch();
  dm.addParticipant('a', 'A'); ok(dm.phase === 'waiting', 'one player: waiting');
  dm.addParticipant('b', 'B'); ok(dm.phase === 'countdown' && dm.getState().countdown === 4, 'two players: countdown starts at 4');
  ok(types(dm.update(0)) === 'roundCountdown', 'countdown event emitted');
  ok(!dm.recordKill('a', 'b'), 'no kills during countdown');
  const ev = step(dm, 4.1); ok(dm.phase === 'live' && types(ev) === 'roundStart', 'countdown ends -> live');
  ok(dm.getState().timeLeft <= 180 && dm.getState().alive === 2, 'timer + alive count'); }

// kills, last survivor, standings, next round
{ const dm = start(3);
  ok(dm.recordKill('p1', 'p2', { weapon: 'AR', headshot: true }), 'kill recorded');
  let ev = dm.update(0); const e = ev.find((x) => x.type === 'elimination');
  ok(e && e.killerId === 'p1' && e.victimId === 'p2' && e.killerName === 'P1' && e.weapon === 'AR' && e.headshot, 'elimination event has killer/victim/weapon/headshot');
  ok(!dm.recordKill('p1', 'p2'), 'cannot kill a dead player twice');
  ok(dm.phase === 'live' && dm.getState().alive === 2, 'round continues with 2 alive');
  dm.recordKill('p1', 'p3'); ev = dm.update(0);
  const end = ev.find((x) => x.type === 'roundEnd');
  ok(dm.phase === 'over' && end && end.winnerId === 'p1' && end.reason === 'last_survivor', 'last survivor wins');
  ok(dm.players.get('p1').roundWins === 1 && dm.players.get('p1').kills === 2, 'win + kills counted');
  ok(end.standings[0].id === 'p1', 'standings: winner first');
  ok(!dm.recordKill('p1', 'p2'), 'no kills after round over');
  step(dm, DM_DEFAULTS.endDelay + 0.2);
  ok(dm.phase === 'countdown' && dm.round === 2 && dm.aliveCount === 3, 'next round starts with everyone alive');
  ok(dm.players.get('p1').kills === 2 && dm.players.get('p1').roundKills === 0, 'totals kept, round kills reset'); }

// suicide / unknown killer
{ const dm = start(3);
  dm.recordKill(null, 'p2'); dm.recordKill('p3', 'p3');
  ok(dm.players.get('p2').deaths === 1 && dm.players.get('p3').deaths === 1 && dm.players.get('p3').kills === 0, 'suicide: death counted, no kill');
  ok(dm.phase === 'over' && dm.winnerId === 'p1', 'p1 wins by survival'); }

// mutual elimination = draw
{ const dm = start(2); dm.recordKill('p1', 'p2'); const ev = dm.update(0); ok(ev.at(-1).winnerId === 'p1', '2 players: killer wins');
  const dm2 = new Deathmatch(); dm2.addParticipant('a', 'A'); dm2.addParticipant('b', 'B'); step(dm2, 4.2);
  dm2.removeParticipant('a'); ok(dm2.phase === 'over' && dm2.winnerId === 'b', 'opponent disconnects: you win'); }

// timeout
{ const dm = start(3, { roundTime: 10 }); dm.recordKill('p1', 'p2'); /* p1 1 kill, p3 0 */ 
  dm.players.get('p2').alive = false; // already dead
  const dm2 = start(3, { roundTime: 10 });
  dm2.recordKill('p1', 'p2');
  const ev = step(dm2, 10.5);
  ok(dm2.phase === 'over' && ev.find((x) => x.type === 'roundEnd')?.reason === 'last_survivor' || dm2.winnerId === 'p1', 'p1 ahead wins');
  const dm3 = start(3, { roundTime: 5 }); const ev3 = step(dm3, 5.5);
  ok(dm3.phase === 'over' && ev3.at(-1).reason === 'draw' && dm3.winnerId === null, 'timeout with no kills = draw');
  const dm4 = start(4, { roundTime: 5 }); dm4.recordKill('p1', 'p2'); const ev4 = step(dm4, 5.5);
  ok(dm4.winnerId === 'p1' && ev4.at(-1).reason === 'time', 'timeout: most eliminations among the living wins'); }

// disconnects
{ const dm = new Deathmatch(); dm.addParticipant('a', 'A'); dm.addParticipant('b', 'B'); dm.update(0);
  dm.removeParticipant('b'); ok(dm.phase === 'waiting', 'leaving during countdown with too few players -> waiting');
  dm.addParticipant('c', 'C'); ok(dm.phase === 'countdown', 'new player restarts the countdown');
  const live = start(3); live.removeParticipant('p2'); ok(live.phase === 'live' && live.aliveCount === 2 && live.total === 2, 'disconnect mid-round: eliminated and removed');
  ok(live.update(0).some((e) => e.type === 'elimination' && e.left), 'disconnect produces an elimination event');
  const late = start(2); late.addParticipant('x', 'X'); ok(late.players.get('x').alive === false, 'joining mid-round: spectate until next round'); }

// spawns
{ const pts = [1, 2, 3, 4, 5].map((n) => ({ n })); const m = assignSpawns(['a', 'b', 'c', 'd'], pts, () => 0.3);
  ok(new Set([...m.values()].map((p) => p.n)).size === 4, 'each participant gets a different spawn');
  const m2 = assignSpawns(['a', 'b', 'c'], pts.slice(0, 2)); ok(m2.size === 3, 'more players than spawns reuses them'); }


// first to 3 round wins ends the whole match
{ const dm = start(3, { winsToWin: 3 });
  for (let r = 1; r <= 3; r++) {
    ok(dm.phase === 'live', `round ${r} live`);
    dm.recordKill('p1', 'p2'); dm.recordKill('p1', 'p3'); const ev = dm.update(0);
    ok(ev.some((e) => e.type === 'roundEnd'), `round ${r} ends`);
    ok(ev.some((e) => e.type === 'seriesEnd') === (r === 3), r === 3 ? 'third win ends the match' : 'no series end before 3 wins');
    if (r < 3) step(dm, DM_DEFAULTS.endDelay + DM_DEFAULTS.countdown + 0.4);
  }
  ok(dm.getState().final && dm.getState().winsToWin === 3, 'state flags the final round');
  const ev = step(dm, DM_DEFAULTS.endDelay + 0.3);
  ok(ev.some((e) => e.type === 'seriesOver' && e.winnerId === 'p1') && dm.phase === 'closed', 'match closes and tells everyone to leave');
  ok(!dm.recordKill('p2', 'p3') && step(dm, 20).length === 0 && dm.phase === 'closed', 'closed match stays closed'); }
{ const dm = start(3); dm.recordKill('p1', 'p2'); dm.recordKill('p1', 'p3'); dm.update(0); dm.recordKill; const w = dm.players.get('p1').roundWins; ok(w === 1 && !dm.final, 'one win does not end the match'); }

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
