// Skins, achievements and tags (shared rules, ProfileStore, and the real server game flow), plus the word filter.
import { SKINS, skinUnlocked, usableSkin, tagsFor, tagText } from '../shared/cosmetics.js';
import { ProfileStore } from '../server/ProfileStore.js';
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
import { censor, isProfane } from '../server/filter.js';
import { handleChat } from '../server/chat.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

// --- filter ---
ok(censor('what the fuck') === 'what the ****' && censor('you sh1t') === 'you ****' && censor('f.u.c.k') === '*******', 'swear words (and disguised ones) are starred out');
ok(censor('class assassin cockpit Scunthorpe pass the ammo') === 'class assassin cockpit Scunthorpe pass the ammo', 'innocent words are left alone');
ok(isProfane('b!tch') && !isProfane('good game'), 'isProfane');
{ const r = handleChat({ id: 'x', name: 'N', tags: ['DEV'] }, { text: 'hello shit' }); ok(r.msg.text === 'hello ****' && r.msg.tg[0] === 'DEV', 'chat is filtered and carries the sender\'s tags'); }
{ const s = new ProfileStore(null); const r = await s.register('fuckface', 'secret1'); ok(r.error, 'a profane username is refused'); }

// --- shared rules ---
ok(SKINS.length >= 11 && new Set(SKINS.map((s) => s.id)).size === SKINS.length, 'a dozen skins with unique ids');
const base = { rating: 1000, peak: 1000, stats: { kills: 0 }, ach: {}, guest: false };
const sk = (id) => SKINS.find((s) => s.id === id);
ok(skinUnlocked(sk('default'), base) && !skinUnlocked(sk('cobalt'), base) && skinUnlocked(sk('cobalt'), { ...base, peak: 1100, rating: 1050 }), 'rating skins use your PEAK rating (dropping later keeps the skin)');
ok(skinUnlocked(sk('sunset'), { ...base, stats: { kills: 10 } }) && !skinUnlocked(sk('sunset'), { ...base, stats: { kills: 9 } }), 'kills skin');
ok(skinUnlocked(sk('phantom'), { ...base, ach: { untouchable: 1 } }) && !skinUnlocked(sk('phantom'), base), 'achievement skin');
ok(usableSkin('prism', base) === 'default' && usableSkin('nope', base) === 'default', 'you cannot wear a skin you do not own');
ok(tagText(['DEV', 'OG']) === '[DEV][OG] ' && tagText([]) === '', 'tag text');
ok(JSON.stringify(tagsFor({ ...base, rating: 1600 }, { dev: true, og: true })) === '["DEV","PRO"]', 'at most 2 tags, DEV first, then the rating tag');
ok(JSON.stringify(tagsFor({ ...base, rating: 1000 }, { og: true })) === '["OG"]' && tagsFor({ ...base, guest: true }, { dev: true, og: true }).length === 0, 'OG for early accounts; guests get no tags');
ok(tagsFor({ ...base, rating: 2300 })[0] === 'LEGEND' && tagsFor({ ...base, rating: 1800 })[0] === 'ELITE', 'rating tags');

// --- store: tags + skins ---
process.env.DEV_USERS = 'BossMan'; process.env.OG_UNTIL = '2999-01-01';
const store = new ProfileStore(null);
const mkAcc = async (n) => { const r = await store.register(n, 'secret1'); return { token: r.token, key: store.keyOf(r.token) }; };
const boss = await mkAcc('BossMan'), a = await mkAcc('Alice'), b = await mkAcc('Bobby'), c = await mkAcc('Carol');
ok(JSON.stringify(store.cosmetics(boss.key).tags) === '["DEV","OG"]' && JSON.stringify(store.cosmetics(a.key).tags) === '["OG"]', 'the developer gets [DEV], early accounts [OG]');
process.env.OG_UNTIL = '2000-01-01'; ok(store.cosmetics(a.key).tags.length === 0, 'after the OG date passes, new accounts no longer get [OG]'); process.env.OG_UNTIL = '2999-01-01';
store.setPrefs(a.key, { skin: 'prism' }); ok(store.get(a.key).skin === 'default', 'equipping a locked skin is ignored by the server');
ok(store.award(a.key, 'untouchable') && !store.award(a.key, 'untouchable') && !store.award(a.key, 'bogus'), 'achievements are awarded once and only real ones');
store.setPrefs(a.key, { skin: 'phantom' }); ok(store.cosmetics(a.key).skin === 'phantom' && store.cosmetics(a.key).tags.includes('GHOST'), 'once owned you can wear it (and untouchable gives the GHOST tag)');

// --- the real game flow: a flawless Deathmatch ---
const arena = loadArena();
const room = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, dm: { joinWindow: 0, countdown: 0.2 } });
const conn = () => ({ sent: [], send(t) { this.sent.push(JSON.parse(t)); }, on() {}, close() {} });
const [ca, cb, cc] = [conn(), conn(), conn()];
const A = room.join(ca, { token: a.token }), B = room.join(cb, { token: b.token }), C = room.join(cc, { token: c.token });
ok(A.skin === 'phantom' && A.tags.includes('GHOST') && ca.sent[0].players.find((p) => p.id === A.id).sk === 'phantom', 'the welcome carries each player\'s skin and tags');
for (let i = 0; i < 40; i++) room.tick(1 / 30);
ok(room.dm.phase === 'live', 'round live');
store.get(a.key).ach = {};                                     // forget the test award: earn them for real
for (let round = 0; round < 3; round++) {
  for (let i = 0; i < 100 && room.dm.phase !== 'live'; i++) room.tick(1 / 30);
  room.dm.recordKill(A.id, B.id, { weapon: 'x', headshot: true }); room.dm.recordKill(A.id, C.id, { weapon: 'x', headshot: true }); room._flush();
  if (round === 0) ok(!!store.get(a.key).ach.flawless_round && ca.sent.some((m) => m.t === 'unlock' && m.ach === 'flawless_round' && m.skins.includes('frost')), 'winning a round without damage awards FLAWLESS ROUND and tells the player which skin it unlocks');
  for (let i = 0; i < 160; i++) room.tick(1 / 30);
}
const ach = store.get(a.key).ach;
ok(ach.match_win && ach.hunter && ach.untouchable, 'a 3-0 sweep with 6 headshot kills and no damage: VICTOR, HEADHUNTER and UNTOUCHABLE');
ok(!store.get(b.key).ach.match_win && !store.get(c.key).ach.flawless_round, 'the losers get nothing');
// damage ruins it
const room2 = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, dm: { joinWindow: 0, countdown: 0.2 } });
const [d1, d2, d3] = [conn(), conn(), conn()]; const D = room2.join(d1, { token: b.token }), E = room2.join(d2, { token: c.token }), F = room2.join(d3, { token: boss.token });
for (let i = 0; i < 40; i++) room2.tick(1 / 30);
D.takeDamage(10); room2.dm.recordKill(D.id, E.id, { weapon: 'x', headshot: false }); room2.dm.recordKill(D.id, F.id, { weapon: 'x', headshot: false }); room2._flush();
ok(!store.get(b.key).ach.flawless_round, 'taking even 10 damage means no FLAWLESS ROUND');
// party rooms and guests earn nothing
const room3 = new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, mode: 'deathmatch', store, party: 'ABCDE', dm: { joinWindow: 0, countdown: 0.2 } });
const P = room3.join(conn(), { token: boss.token }); ok(P.key === null && P.tags.includes('DEV'), 'party players still show their tags and skin, but earn no achievements or rating (key is null)');
room3._award(P, 'match_win'); ok(!store.get(boss.key).ach.match_win, 'and nothing is awarded in a party');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
