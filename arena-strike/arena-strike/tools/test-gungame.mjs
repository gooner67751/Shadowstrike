import { GunGame, GG_LADDER } from '../shared/modes/GunGame.js';
import { WEAPONS } from '../shared/weapons.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const step = (g, s) => { const ev = []; for (let t = 0; t < s * 10; t++) ev.push(...g.update(0.1)); return ev; };
const mk = (n = 3, o) => { const g = new GunGame(o); for (let i = 1; i <= n; i++) g.addParticipant('p' + i, 'P' + i); step(g, 3.3); return g; };

ok(GG_LADDER.length === 10 && new Set(GG_LADDER).size === 10 && GG_LADDER.every((id) => WEAPONS[id]), 'ladder: 10 distinct real weapons');
{ const g = new GunGame(); g.addParticipant('a', 'A'); ok(g.phase === 'waiting', 'waits for 2 players');
  g.addParticipant('b', 'B'); ok(g.phase === 'countdown' && g.getState('a').countdown === 3, 'countdown starts');
  ok(!g.recordKill('a', 'b'), 'no kills in countdown'); step(g, 3.2); ok(g.phase === 'live', 'goes live'); }
{ const g = mk();
  ok(g.weaponFor('p1') === GG_LADDER[0], 'everyone starts at level 1');
  g.recordKill('p1', 'p2', { weapon: 'AR', headshot: true }); const e = g.update(0).find((x) => x.type === 'elimination');
  ok(g.players.get('p1').level === 1 && g.weaponFor('p1') === GG_LADDER[1], 'kill promotes the killer');
  ok(e.killerLevel === 1 && e.victimLevel === 0 && !e.victimDropped && e.headshot, 'event data (level 0 victim cannot drop)');
  g.recordKill('p2', 'p1'); ok(g.players.get('p1').level === 0 && g.players.get('p2').level === 1, 'death drops you one level, killer rises');
  g.recordKill('p3', 'p3'); ok(g.players.get('p3').level === 0 && g.players.get('p3').kills === 0, 'suicide: no kill, no negative level');
  g.recordKill(null, 'p2'); ok(g.players.get('p2').level === 0, 'environment death drops a level');
  ok(g.getState('p1').nextWeapon === GG_LADDER[1], 'state shows next weapon'); }
{ const g = mk(2);
  for (let i = 0; i < 9; i++) g.recordKill('p1', 'p2');
  ok(g.phase === 'live' && g.getState('p1').level === 9 && g.getState('p1').nextWeapon === null, 'level 10 reached, still live');
  g.recordKill('p1', 'p2'); const ev = g.update(0);
  ok(g.phase === 'over' && g.winnerId === 'p1' && ev.some((e) => e.type === 'matchEnd' && e.winnerName === 'P1'), 'kill with the last weapon wins');
  ok(g.players.get('p1').wins === 1, 'win counted'); ok(!g.recordKill('p2', 'p1'), 'no kills after the match ends');
  step(g, 7.2); ok(g.phase === 'countdown' && g.match === 2 && g.players.get('p1').level === 0, 'next match: ladder reset');
  ok(g.players.get('p1').kills === 10 && g.players.get('p1').wins === 1, 'totals kept'); }
{ const g = mk(3); g.recordKill('p1', 'p2'); g.recordKill('p1', 'p3'); g.recordKill('p2', 'p3');
  ok(g.standings()[0].id === 'p1' && g.standings()[1].id === 'p2', 'standings sorted by level');
  g.removeParticipant('p3'); g.removeParticipant('p2'); ok(g.phase === 'waiting', 'too few players -> waiting'); }

// first to 3 ladder wins ends the series
{ const g = mk(2);
  for (let m = 1; m <= 3; m++) {
    for (let i = 0; i < 10; i++) g.recordKill('p1', 'p2');
    const ev = g.update(0); ok(ev.some((e) => e.type === 'seriesEnd') === (m === 3), `ladder win ${m}: series end only on the 3rd`);
    if (m < 3) step(g, 7.2 + 3.2);
  }
  ok(g.getState('p1').final, 'final flagged');
  const ev = step(g, 7.3); ok(ev.some((e) => e.type === 'seriesOver') && g.phase === 'closed', 'series closes after the last banner'); }

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
