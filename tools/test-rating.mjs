// Rating system: FIDE-style Elo maths, match scoring, persistence, leaderboard (store + HTTP API).
import { expected, kFactor, rateMatch, placesFromStandings, START_RATING, MIN_RATING } from '../shared/rating.js';
import { ProfileStore } from '../server/ProfileStore.js';
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
import { startGame } from '../server/index.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const T = (n) => 'token-' + n.repeat(20);
/** A store with real accounts; T(n) is a valid login token for account `User_n`. */
async function accounts(names = 'abcz', store = new ProfileStore(null)) {
  for (const n of names) { const r = await store.register('User_' + n, 'secret1'); store.sessions.set(ProfileStore.keyFor(T(n)), { key: store.accounts.get('user_' + n).profileKey, t: Date.now() }); }
  return store;
}

// ---- the maths (chess / FIDE)
ok(near(expected(1000, 1000), 0.5) && near(expected(1400, 1000), 1 / (1 + 10 ** (-400 / 400))) && expected(1400, 1000) > 0.9, 'expected score follows the 400-point logistic');
ok(near(expected(1200, 1000) + expected(1000, 1200), 1), 'expected scores of two players add up to 1');
ok(kFactor(0, 1000) === 40 && kFactor(29, 1500) === 40 && kFactor(30, 1500) === 20 && kFactor(100, 2399) === 20 && kFactor(100, 2400) === 10, 'K = 40 (first 30 games), 20, 10 from 2400');
{ const r = rateMatch([{ id: 'a', rating: 1000, games: 0, place: 1 }, { id: 'b', rating: 1000, games: 0, place: 2 }]);
  ok(r.get('a').delta === 20 && r.get('b').delta === -20 && r.get('a').rating === 1020, 'equal new players: winner +20, loser -20'); }
{ const r = rateMatch([{ id: 'a', rating: 1400, games: 50, place: 1 }, { id: 'b', rating: 1000, games: 50, place: 2 }]);
  ok(r.get('a').delta === 2 && r.get('b').delta === -2, `a favourite beating an underdog gains little (${r.get('a').delta})`); }
{ const r = rateMatch([{ id: 'a', rating: 1400, games: 50, place: 2 }, { id: 'b', rating: 1000, games: 50, place: 1 }]);
  ok(r.get('a').delta === -18 && r.get('b').delta === 18, `an upset moves ratings a lot (${r.get('b').delta})`); }
{ const r = rateMatch([{ id: 'a', rating: 1200, games: 50, place: 1 }, { id: 'b', rating: 1000, games: 50, place: 1 }]);
  ok(r.get('a').delta < 0 && r.get('b').delta > 0, 'a draw takes points from the higher-rated player'); }
{ const r = rateMatch([{ id: 'a', rating: 1000, games: 0, place: 1 }, { id: 'b', rating: 1000, games: 0, place: 2 }, { id: 'c', rating: 1000, games: 0, place: 3 }]);
  ok(r.get('a').delta === 20 && r.get('b').delta === 0 && r.get('c').delta === -20, 'three players: 1st +20, 2nd 0, 3rd -20'); }
ok(rateMatch([{ id: 'a', rating: MIN_RATING, games: 0, place: 2 }, { id: 'b', rating: 1000, games: 0, place: 1 }]).get('a').rating === MIN_RATING, 'rating never drops below the floor');
{ const pl = placesFromStandings([{ id: 1, name: 'x', wins: 3, kills: 5, deaths: 1 }, { id: 2, name: 'y', wins: 1, kills: 2, deaths: 3 }, { id: 3, name: 'z', wins: 1, kills: 2, deaths: 3 }, { id: 4, name: 'w', wins: 0, kills: 0, deaths: 4 }]);
  ok(pl.get(1) === 1 && pl.get(2) === 2 && pl.get(3) === 2 && pl.get(4) === 4, 'identical results share a place'); }

// ---- store: persistence + leaderboard
{ const store = await accounts('abcd');
  const keys = ['a', 'b', 'c', 'd'].map((n) => store.keyOf(T(n)));
  ok(store.get(keys[0]).rating === START_RATING && store.get(keys[0]).games === 0, 'new profiles start at the start rating with 0 games');
  ok(store.leaderboard().total === 0, 'players with no rated games are not on the leaderboard');
  store.applyRating(keys[0], 1050); store.applyRating(keys[1], 1200); store.applyRating(keys[2], 1200);
  const lb = store.leaderboard(2, keys[0]);
  ok(lb.total === 3 && lb.top.length === 2 && lb.top[0].rating === 1200 && lb.top[0].rank === 1 && lb.top[1].rank === 2, 'leaderboard is sorted best first and limited');
  ok(lb.you && lb.you.rank === 3 && lb.you.rating === 1050 && lb.you.you, 'it also returns your own rank when you are outside the top list');
  ok(!JSON.stringify(lb).includes(keys[0]), 'no token hashes leak through the leaderboard'); }

// ---- a real match end: ratings change on the server and are announced
{ const arena = loadArena(); const store = await accounts('abc');
  const room = new GameRoom({ world: arena.world, spawns: arena.spawns, store, dm: { minPlayers: 2, countdown: 0.1, winsToWin: 1 } });
  const mkConn = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); }, close() {} });
  const ca = mkConn(), cb = mkConn();
  const A = room.join(ca, { name: 'A', token: T('a') }), B = room.join(cb, { name: 'B', token: T('b') });
  for (let i = 0; i < 10; i++) room.tick(1 / 30);
  room.dm.players.get(A.id).roundWins = 1; room.dm.players.get(A.id).kills = 3;
  room._rateMatch();
  const ra = ca.msgs.find((m) => m.t === 'rating'), rb = cb.msgs.find((m) => m.t === 'rating');
  ok(ra && ra.rating === 1020 && ra.delta === 20 && ra.place === 1 && ra.of === 2, 'winner gets +20 and is told');
  ok(rb && rb.rating === 980 && rb.delta === -20 && rb.place === 2, 'loser gets -20 and is told');
  ok(store.get(store.keyOf(T('a'))).rating === 1020 && store.get(store.keyOf(T('a'))).games === 1, 'saved in the profile');
  const room2 = new GameRoom({ world: arena.world, spawns: arena.spawns, store, dm: { minPlayers: 2, countdown: 0.1 } });
  const solo = room2.join(mkConn(), { name: 'S', token: T('c') }); room2._rateMatch();
  ok(store.get(store.keyOf(T('c'))).games === 0, 'a match with fewer than two rated players is not rated'); }

// ---- quitting a match early is a loss
{ const arena = loadArena(); const mkConn = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); }, close() { this.closed = true; } });
  const mkRoom = (store) => new GameRoom({ world: arena.world, spawns: arena.spawns, store, dm: { minPlayers: 2, countdown: 0.1 } });
  const st = () => accounts('abc'), rating = (store, n) => store.get(store.keyOf(T(n)));
  // two players: the one who is losing leaves -> the other wins by forfeit right away
  { const store = await st(), room = mkRoom(store), ca = mkConn(), cb = mkConn();
    const A = room.join(ca, { name: 'A', token: T('a') }), B = room.join(cb, { name: 'B', token: T('b') });
    for (let i = 0; i < 10; i++) room.tick(1 / 30);
    room.dm.players.get(A.id).roundWins = 2; room.dm.players.get(B.id).roundWins = 0;     // A is winning...
    room.leave(B.id);                                                                       // ...B quits
    ok(rating(store, 'b').rating === 980 && rating(store, 'b').games === 1 && rating(store, 'b').stats.losses === 1, 'the player who quits loses rating (-20) and gets a loss');
    ok(rating(store, 'a').rating === 1020 && ca.msgs.some((m) => m.t === 'rating' && m.delta === 20 && m.place === 1), 'the player who stays gains it and is told');
    ok(ca.msgs.some((m) => m.t === 'matchover' && m.forfeit) && ca.closed && room.dm.phase === 'waiting' && room.leavers.length === 0, 'the match ends, the winner goes back to the lobby, the room resets');
    ok(rating(store, 'a').stats.wins === 1, 'the winner gets a win'); }
  // the player who is winning can also not be punished: even the LEADER quitting is a loss
  { const store = await st(), room = mkRoom(store), ca = mkConn(), cb = mkConn();
    const A = room.join(ca, { name: 'A', token: T('a') }), B = room.join(cb, { name: 'B', token: T('b') });
    for (let i = 0; i < 10; i++) room.tick(1 / 30);
    room.dm.players.get(A.id).roundWins = 2; room.leave(A.id);
    ok(rating(store, 'a').rating === 980 && rating(store, 'b').rating === 1020, 'quitting while ahead is still a loss'); }
  // three players: the match goes on, the leaver is rated last when it ends
  { const store = await st(), room = mkRoom(store), cs = [mkConn(), mkConn(), mkConn()];
    const [A, B, C] = ['a', 'b', 'c'].map((n, i) => room.join(cs[i], { name: n.toUpperCase(), token: T(n) }));
    for (let i = 0; i < 10; i++) room.tick(1 / 30);
    room.dm.players.get(A.id).roundWins = 1; room.dm.players.get(B.id).roundWins = 0; room.dm.players.get(C.id).roundWins = 2;
    room.leave(A.id);
    ok(room.size === 2 && room.dm.phase !== 'waiting' && rating(store, 'a').games === 0, 'with two players left the match continues (leaver rated at the end)');
    room.dm.players.get(C.id).roundWins = 3; room._rateMatch();
    ok(rating(store, 'c').rating > 1000 && rating(store, 'b').rating < 1000 + 1 && rating(store, 'a').rating < rating(store, 'b').rating + 1, 'leaver ends below the others');
    ok(rating(store, 'a').rating < 1000 && rating(store, 'a').games === 1, 'the leaver lost rating even though they had won a round'); }
  // leaving after the match is decided, or while only waiting, costs nothing
  { const store = await st(), room = mkRoom(store), ca = mkConn();
    room.join(ca, { name: 'A', token: T('a') }); room.leave('p1');
    ok(rating(store, 'a').games === 0 && rating(store, 'a').stats.losses === 0, 'leaving while waiting for an opponent is free'); }
  // winning one round but losing the match still loses rating (the match is what is rated)
  { const store = await st(), room = mkRoom(store), ca = mkConn(), cb = mkConn();
    const A = room.join(ca, { name: 'A', token: T('a') }), B = room.join(cb, { name: 'B', token: T('b') });
    for (let i = 0; i < 10; i++) room.tick(1 / 30);
    room.dm.players.get(A.id).roundWins = 1; room.dm.players.get(B.id).roundWins = 3; room._rateMatch();
    ok(rating(store, 'a').rating === 980 && rating(store, 'b').rating === 1020, 'one round won but the match lost = rating lost (match result decides)'); } }

// ---- HTTP API
{ const g = await startGame(0, { profileFile: null });
  const base = `http://127.0.0.1:${g.port}`;
  await accounts('z', g.store); const k = g.store.keyOf(T('z')); g.store.applyRating(k, 1333);
  const lb = await (await fetch(base + '/api/leaderboard', { headers: { 'X-Token': T('z') } })).json();
  ok(lb.total === 1 && lb.top[0].username === 'User_z' && lb.top[0].rating === 1333 && lb.you?.rank === 1, 'GET /api/leaderboard works');
  const pr = await (await fetch(base + '/api/profile', { headers: { 'X-Token': T('z') } })).json();
  ok(pr.rating === 1333 && pr.games === 1, 'the profile API includes your rating');
  const anon = await (await fetch(base + '/api/leaderboard')).json(); ok(anon.you === null && anon.top.length === 1, 'the leaderboard is public');
  g.stop(); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
