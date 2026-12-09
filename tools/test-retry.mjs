// A sleeping server (free hosting) or a flaky network: the client keeps trying and connects as soon as the server is up.
import net from 'node:net';
import { startGame } from '../server/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// find a free port, then leave it closed (the "server" is asleep)
const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
globalThis.location = { protocol: 'http:', host: `127.0.0.1:${port}` };
const { Net } = await import('../public/js/net/Net.js');

// 1. nothing listening: gives up after the "quick" window, and says why
{ Net.pollOnly = false; const n = new Net(); const t0 = Date.now(); let err = null; await n.connectRetry({ mode: 'deathmatch', name: 'X' }, { quickMs: 2500 }).catch((e) => { err = e; });
  ok(err && Date.now() - t0 < 9000, `refused connections: gives up after the quick window (${Date.now() - t0} ms)`); ok(/websocket|https/.test(Net.diagText()), 'and records why: ' + Net.diagText()); }

// 2. the server wakes up after ~4 s: the client connects on its own and reports progress meanwhile
{ Net.pollOnly = false; const n = new Net(); const status = []; let g = null;
  setTimeout(async () => { g = await startGame(port, { profileFile: null, dm: { joinWindow: 0, countdown: 0.2 } }); }, 4000);
  const w = await n.connectRetry({ mode: 'lobby', name: 'Sleepy' }, { quickMs: 20000, onStatus: (a, s) => status.push([a, s]) }).catch(() => null);
  ok(w && w.id, 'connects once the server has woken up'); ok(status.length >= 1, `it reported progress while waiting (${status.length} updates)`);
  ok(n.handlers && typeof n.handlers === 'object', 'handlers survive the retries');
  // 3. real answers are not retried
  const m = new Net(); const t0 = Date.now(); let e2 = null; await m.connectRetry({ mode: 'deathmatch', party: 'ZZZZZ', name: 'Q' }, { patientMs: 30000 }).catch((e) => { e2 = e; });
  ok(e2 && e2.message === 'noparty' && Date.now() - t0 < 3000, 'a wrong party code fails at once (no retrying)');
  // 4. handlers registered before connecting are kept after failed attempts
  n.close(); g?.stop(); }
{ Net.pollOnly = false; const n = new Net(); let got = 0; n.on('lobby', () => got++); let g = null;
  setTimeout(async () => { g = await startGame(port, { profileFile: null }); }, 2500);
  await n.connectRetry({ mode: 'lobby', name: 'H1' }, { quickMs: 15000 });
  const n2 = new Net(); await n2.connectRetry({ mode: 'lobby', name: 'H2' }, { quickMs: 15000 }); await sleep(600);
  ok(got > 0, 'handlers set before the first (failed) attempt still work afterwards'); n.close(); n2.close(); g.stop(); }
// 5. health endpoint
{ const g = await startGame(port, { profileFile: null }); const r = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json(); ok(r.ok === true, '/api/health answers'); g.stop(); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
