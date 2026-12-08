// Live chat: lobby, deathmatch, gun game and party rooms; cleaning, rate limit, isolation between rooms.
import { startGame } from '../server/index.js';
import { cleanChat, ChatLimiter } from '../server/chat.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- cleaning ---
ok(cleanChat('  hi\n\tthere\u0000  ') === 'hi there', 'whitespace and control characters are cleaned');
ok(cleanChat('x'.repeat(500)).length === 120, 'long messages are cut to 120 characters');
ok(cleanChat(42) === '' && cleanChat(null) === '' && cleanChat('   ') === '', 'non-text and empty messages are dropped');
ok(cleanChat('<img src=x onerror=alert(1)>') === '<img src=x onerror=alert(1)>', 'HTML is left as text (the client only ever uses textContent)');
// --- rate limit ---
{ let t = 0; const l = new ChatLimiter(() => t); const r = []; for (let i = 0; i < 6; i++) r.push(l.allow('m' + i));
  ok(r.slice(0, 4).every((x) => x === null) && r[4] === 'slow', 'burst of 4, then SLOW DOWN');
  t += 1300; ok(l.allow('later') === null, 'one more every ~1.2 s');
  t += 5000; l.allow('same'); t += 100; ok(l.allow('same') === 'dup', 'the same text twice in a row is dropped'); }

// --- rooms ---
const g = await startGame(0, { profileFile: null, dm: { joinWindow: 0, countdown: 0.3 } });
const mk = async (join) => { const c = { msgs: [], ws: new WebSocket(`ws://127.0.0.1:${g.port}/ws`) }; c.ws.onmessage = (e) => c.msgs.push(JSON.parse(e.data));
  await new Promise((r) => { c.ws.onopen = r; }); c.ws.send(JSON.stringify({ t: 'join', ...join })); await sleep(120); c.say = (text) => c.ws.send(JSON.stringify({ t: 'chat', text })); c.chat = () => c.msgs.filter((m) => m.t === 'chat'); return c; };

const l1 = await mk({ mode: 'lobby', name: 'Ann' }), l2 = await mk({ mode: 'lobby', name: 'Bob' });
const d1 = await mk({ mode: 'deathmatch', name: 'Cy' }), d2 = await mk({ mode: 'deathmatch', name: 'Di' });
const g1 = await mk({ mode: 'gungame', name: 'Ed' });
const p1 = await mk({ mode: 'deathmatch', party: 'new', name: 'Fay' }); const code = p1.msgs[0].state.party; const p2 = await mk({ mode: 'deathmatch', party: code, name: 'Gus' });

l1.say('hello lobby'); await sleep(100);
ok(l1.chat().length === 1 && l2.chat().length === 1 && l2.chat()[0].text === 'hello lobby' && l2.chat()[0].name === 'Ann' && l2.chat()[0].id === l1.msgs[0].id, 'lobby chat reaches everyone in the lobby (sender included) with name and id');
ok(d1.chat().length === 0 && g1.chat().length === 0 && p1.chat().length === 0, 'lobby chat stays in the lobby');
d1.say('gg in deathmatch'); await sleep(100);
ok(d1.chat().length === 1 && d2.chat().length === 1 && d2.chat()[0].name === 'Cy', 'deathmatch chat works (even while waiting for players)');
ok(g1.chat().length === 0 && l1.chat().length === 1 && p1.chat().length === 0, 'and does not leak into other rooms');
g1.say('gun game here'); await sleep(100); ok(g1.chat().length === 1 && g1.chat()[0].text === 'gun game here', 'gun game chat works');
p1.say('secret party talk'); await sleep(100); ok(p1.chat().length === 1 && p2.chat().length === 1 && d1.chat().length === 1, 'party chat is private to the party');
// rate limit over the wire: the sender is told, nobody else gets the spam
for (let i = 0; i < 8; i++) l2.say('spam ' + i); await sleep(200);
ok(l1.chat().filter((m) => m.text.startsWith('spam')).length === 4 && l2.chat().some((m) => m.sys && m.text === 'SLOW DOWN'), 'spam: only 4 get through and the sender gets SLOW DOWN');
const before = l1.chat().length + l2.chat().length; l1.ws.send(JSON.stringify({ t: 'chat', text: { evil: 1 } })); l1.ws.send(JSON.stringify({ t: 'chat', text: '   ' })); await sleep(100);
ok(l1.chat().length + l2.chat().length === before, 'garbage and blank messages are ignored');
for (const c of [l1, l2, d1, d2, g1, p1, p2]) c.ws.close();
g.stop(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
