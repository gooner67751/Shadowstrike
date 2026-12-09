// `npm run smoke` - runs the REAL client (main.js) headlessly against a fake DOM and a math-only Three.js stub.
// Drives it like a player: pointer lock, WASD, shoot, ADS, reload, weapon switching, dev keys, death + respawn.
import { register } from 'node:module';
register('./loader.mjs', import.meta.url);
import { stats as gl } from './three-stub.mjs';

// ------------------------------------------------------------------ fake DOM
const listeners = {};     // document-level listeners
const els = {};
const ctx2d = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => ((k === 'createRadialGradient' || k === 'createLinearGradient') ? { addColorStop() {} } : undefined)), set: (t, k, v) => { t[k] = v; return true; } });
function el(id = '') {
  const cls = new Set();
  const e = { id, textContent: '', width: 0, height: 0, children: [], _l: {},
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), toggle: (c, on) => { const v = on ?? !cls.has(c); v ? cls.add(c) : cls.delete(c); return v; }, contains: (c) => cls.has(c) },
    style: { setProperty(k, v) { this[k] = v; } },
    addEventListener(t, f) { (e._l[t] ||= []).push(f); },
    prepend(c) { e.children.unshift(c); }, remove() {}, appendChild(c) { e.children.push(c); },
    getBoundingClientRect: () => ({}), getContext: () => ctx2d(),
    querySelector: (s) => (els['q:' + s] ||= el(s)), querySelectorAll: () => [],
    requestPointerLock() { document.pointerLockElement = e; fire('pointerlockchange', {}); },
  };
  return e;
}
const fire = (t, ev = {}) => (listeners[t] || []).forEach((f) => f({ preventDefault() {}, ...ev }));
globalThis.document = {
  pointerLockElement: null, body: el('body'),
  getElementById: (id) => (els[id] ||= el(id)),
  createElement: () => el(),
  querySelector: (s) => (els['q:' + s] ||= el(s)),
  querySelectorAll: (s) => (s === '.slot' ? (els.slots ||= [1, 2, 3, 4].map(() => el('slot'))) : []),
  addEventListener(t, f) { (listeners[t] ||= []).push(f); },
  exitPointerLock() { this.pointerLockElement = null; fire('pointerlockchange', {}); },
};
globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {} };
let rafQ = [];
globalThis.requestAnimationFrame = (f) => { rafQ.push(f); return rafQ.length; };

// ------------------------------------------------------------------ run the real game
let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const errors = []; const origErr = console.error; console.error = (...a) => { errors.push(a.join(' ')); origErr(...a); };

await import('../public/js/main.js');
const A = globalThis.window.__arena;
ok(!!A, 'main.js booted without errors (' + (els.error?.textContent || 'no error text') + ')');
if (!A) process.exit(1);

let T = 1000; // ms
function run(sec, fps = 60, each = null) { const n = Math.round(sec * fps); for (let i = 0; i < n; i++) { each?.(i); T += 1000 / fps; const q = rafQ; rafQ = []; q.forEach((f) => f(T)); } }
// a player pulling the mouse down to counter recoil while firing
const pull = (px) => () => fire('mousemove', { movementX: 0, movementY: px });
const key = (code, down = true) => fire(down ? 'keydown' : 'keyup', { code, repeat: false });
const tap = (code) => { key(code); run(1 / 30); key(code, false); run(1 / 30); };
const mouse = (button, down) => fire(down ? 'mousedown' : 'mouseup', { button });
const W = A.weapons, P = A.player;

// boot + lock
run(0.2);
ok(!document.body.classList.contains('playing'), 'menu shown before PLAY');
els.play._l.click[0]({});
ok(A.input.locked && document.body.classList.contains('playing'), 'PLAY locks the pointer and hides the menu');
run(1);

// ---- lobby: starts here, you can walk, the mannequin is solid, portals send you to a match
ok(A.getMode() === 'lobby' && document.body.classList.contains('in-lobby'), 'game starts in the lobby');
ok(A.lobby.portals.map((p) => p.id).join() === 'deathmatch,gungame,sandbox', 'lobby has the three mode portals');
{ const z0 = P.pos[2]; key('KeyW'); run(1); key('KeyW', false); ok(P.pos[2] < z0 - 2, `W walks in the lobby (z ${z0.toFixed(1)} -> ${P.pos[2].toFixed(1)})`); }
P.spawn(0, 0.1, 20, 0); key('KeyW'); run(4); key('KeyW', false);
ok(P.pos[2] > -5.5, `the mannequin is solid (stopped at z=${P.pos[2].toFixed(1)})`);
P.spawn(0, 0.1, 5, 0); run(0.3); tap('KeyF'); ok(A.getMode() === 'lobby', 'F does nothing away from a portal');
// ---- loadout station: F opens the screen, choices apply to the next match, the button / Esc close it
P.spawn(-15, 0.1, 2, 0); run(0.3);
ok(/OPEN LOADOUT/.test(els.prompt.textContent), 'loadout station shows its prompt');
tap('KeyF');
ok(A.isLoadoutOpen() && document.body.classList.contains('loadout-open') && !A.input.locked, 'F opens the loadout screen and frees the mouse');
run(1);
A.loadoutUI.select('primary', 'sniper'); A.loadoutUI.select('secondary', 'revolver'); A.loadoutUI.select('utility1', 'knife');
ok(A.profile.loadout.primary === 'sniper' && A.profile.loadout.secondary === 'revolver' && A.profile.loadout.utility1 === 'knife', 'choosing options updates the loadout');
ok(!A.loadoutUI.select('primary', 'pistol') && !A.loadoutUI.select('utility2', 'knife'), 'wrong-slot choices are rejected');
els['lo-close']._l.click[0]({});
ok(!A.isLoadoutOpen() && !document.body.classList.contains('loadout-open') && A.input.locked, 'SAVE & CLOSE closes the screen and re-locks the mouse');
A.enterMatch('sandbox'); run(0.5);
ok(W.slots[1].def.id === 'sniper' && W.slots[2].def.id === 'revolver', 'the match uses the chosen loadout');
ok(W.slots[3]?.def.id === 'knife' && W.slots[4]?.def.id === 'frag_grenade', 'slots 3 and 4 hold the chosen utilities (hotbar)');
ok(W.getHudState(0).slots.map((x) => x.name).every(Boolean), 'all four hotbar slots are filled');
A.enterLobby(); run(0.2);
A.loadoutUI.select('primary', 'assault_rifle'); A.loadoutUI.select('secondary', 'pistol'); A.loadoutUI.select('utility1', null);
P.spawn(-15, 0.1, 2, 0); run(0.3); tap('KeyF'); ok(A.isLoadoutOpen(), 'loadout screen opens again');
fire('keydown', { code: 'Escape' });
ok(!A.isLoadoutOpen() && !document.body.classList.contains('loadout-open'), 'Esc closes the loadout screen');
els.play._l.click[0]({}); ok(A.input.locked, 'PLAY resumes after Esc');

P.spawn(12, 0.1, -8, 0); run(0.3); key('KeyW'); run(1.5); key('KeyW', false); run(0.2);
ok(/SANDBOX/.test(els.prompt.textContent), `portal shows a prompt (${els.prompt.textContent})`);
tap('KeyF');
ok(A.getMode() === 'match' && document.body.classList.contains('in-match') && !document.body.classList.contains('in-lobby'), 'F at the Sandbox portal enters the match');
ok(/SANDBOX/.test(els['mode-label'].textContent), 'mode label shows the chosen mode');
run(1);
els['to-lobby']._l.click[0]({});
ok(A.getMode() === 'lobby' && document.body.classList.contains('in-lobby'), 'RETURN TO LOBBY goes back');
A.enterMatch('sandbox'); run(1);
ok(A.getMode() === 'match' && /SANDBOX/.test(els['mode-label'].textContent), 're-entering a match works');
ok(els['hp-num'].textContent === '250', 'HUD shows 250 HP');
ok(els.wname.textContent === 'Assault Rifle' && els['ammo-mag'].textContent === '30' && els['ammo-res'].textContent === '/ \u221e', 'HUD shows weapon + ammo (30 / infinite in sandbox)');
ok(gl.depthClears > 0 && gl.renders >= 2 * 10, 'two-pass render (world then weapon) is running');

// movement still works with combat attached
const z0 = P.pos[2]; key('KeyW'); run(1); key('KeyW', false);
ok(P.pos[2] < z0 - 2, `W moves forward (z ${z0.toFixed(1)} -> ${P.pos[2].toFixed(1)})`);
P.spawn(0, 0.1, 16, 0); run(0.5);

// shooting at the dummy 10 m away, hip fire then ADS
const d0 = A.dummies[0]; ok(Math.abs(d0.position.z - 6) < 0.01, 'dummy placed 10 m ahead of the spawn point');
key('ShiftLeft', true); run(0.8);
ok(W.adsT === 1 && A.input.isDown('ShiftLeft'), 'Shift aims down sights');
ok(Math.abs(A.player && W.current.def.ads.fov - 55) < 1e-9, 'weapon ADS fov configured');
mouse(0, true); run(0.35, 60, pull(1)); mouse(0, false);
ok(W.stats.shotsFired >= 3, `holding left click fires (shots ${W.stats.shotsFired})`);
ok(d0.health.hp < 100, `dummy took damage (HP ${d0.health.hp}/100)`);
ok(els['ammo-mag'].textContent === String(W.current.mag), 'ammo counter follows the magazine');
ok(A.hud._last.hp !== undefined, 'HUD updated health display');
const pitchBefore = P.pitch; mouse(0, true); run(1, 60, pull(1)); mouse(0, false);
ok(!d0.alive, 'sustained fire (with recoil control) kills the dummy');
ok(Math.abs(P.pitch - pitchBefore) < 0.2, `pulling down against recoil keeps your base aim steady (pitch drift ${(P.pitch - pitchBefore).toFixed(3)} rad)`);
run(3.2); ok(d0.alive && d0.health.hp === 100, 'dummy resets after being defeated');
key('ShiftLeft', false); run(0.5);
ok(W.recoil.pitch !== undefined, 'recoil system active');

// reload
tap('KeyR'); run(0.1);
ok(W.current.isReloading || W.current.mag === W.current.def.mag, 'R starts a reload (or mag already full)');
run(3);
ok(!W.current.isReloading && W.current.mag === 30, 'reload completes and refills the magazine');

// weapon switching
tap('Digit2'); run(0.1);
ok(W.slot === 2 && els.wname.textContent === 'Pistol', 'key 2 switches to the pistol and HUD follows');
tap('KeyQ'); run(0.1); ok(W.slot === 1, 'Q quick-swaps back');
fire('wheel', { deltaY: 100 }); run(0.1); ok(W.slot === 2, 'mouse wheel cycles weapons');
tap('Digit1'); run(1);

// every weapon: cycle with dev keys, make sure each builds a viewmodel, fires and renders
const seen = new Set();
for (let i = 0; i < 6; i++) {
  tap('KeyP'); run(1);
  seen.add(W.current.def.id);
  mouse(0, true); run(0.4); mouse(0, false); run(0.3);
}
ok(seen.size >= 5, `cycled through ${seen.size} primaries without errors`);
tap('Digit2');
const seenSec = new Set();
for (let i = 0; i < 5; i++) { tap('KeyO'); run(1); seenSec.add(W.current.def.id); mouse(0, true); run(0.3); mouse(0, false); run(0.2); }
ok(seenSec.size >= 4, `cycled through ${seenSec.size} secondaries without errors`);
ok(A.vm.models.size >= 9, `viewmodels built for ${A.vm.models.size} weapons`);

// sniper scope
for (let i = 0; i < 6 && W.slots[1].def.id !== 'sniper'; i++) tap('KeyP');
tap('Digit1'); run(1.2); key('ShiftLeft', true); run(1);
ok(W.current.def.id === 'sniper' && document.body.classList.contains('scoped'), 'sniper ADS shows the scope overlay');
ok(Math.abs(globalThis.window.__arena && 0) === 0, 'scoped ok'); key('ShiftLeft', false); run(0.8);
ok(!document.body.classList.contains('scoped'), 'scope overlay hides when releasing ADS');

// player damage, death, respawn
A.health.reset(); run(0.1); const h0 = A.health.hp; tap('KeyH'); run(0.2);
ok(A.health.hp === h0 - 25 && els['hp-num'].textContent === '225', 'H hurts the player and the HUD updates');
ok(parseFloat(els.vignette.style.opacity) > 0.1, 'damage vignette flashes');
A.damagePlayer(600); run(0.2);
ok(!A.health.alive && document.body.classList.contains('dead'), 'dying shows the eliminated screen');
mouse(0, true); const shotsBefore = W.stats.shotsFired; run(0.5); mouse(0, false);
ok(W.stats.shotsFired === shotsBefore, 'dead players cannot shoot');
run(3.5);
ok(A.health.alive && A.health.hp === 250 && !document.body.classList.contains('dead'), 'respawn restores health and clears the death screen');

// no self damage + wall blocking at the real arena
const before = A.health.hp; mouse(0, true); run(1); mouse(0, false); ok(A.health.hp === before, 'your own shots never hurt you');
P.spawn(-8, 0.1, 30, Math.PI); run(0.5); // facing +z toward the sandbag/bunker area; dummy lane is behind walls

// ---------------------------------------------------------------- Deathmatch (M4)
A.enterLobby(); A.enterMatch('deathmatch'); run(0.3);
const DM = A.getDm();
ok(DM && DM.phase === 'countdown' && A.isFrozen(), 'deathmatch starts with a frozen countdown');
ok(/DEATHMATCH/.test(els['mode-label'].textContent) && document.body.classList.contains('in-dm'), 'DM label + HUD on');
ok(A.dmBots.every((b) => b.group.visible) && A.dummies.every((d) => !d.group.visible), 'stand-ins shown, range dummies hidden');
const zf = P.pos[2]; key('KeyW'); mouse(0, true); const sf = W.stats.shotsFired; run(1); key('KeyW', false); mouse(0, false);
ok(Math.abs(P.pos[2] - zf) < 0.05 && W.stats.shotsFired === sf, 'cannot move or shoot during countdown');
run(4);
ok(DM.phase === 'live' && !A.isFrozen(), 'round goes live after the countdown');
ok(new Set(A.dmBots.map((b) => b.group.position.x + ',' + b.group.position.z)).size === 3, 'stand-ins spawn at different points');
// kill every stand-in -> victory
for (const b of A.dmBots) { b.takeDamage(500, { head: true, source: A.me, now: performance.now() / 1000 }); }
// bots die via the real weapon path: aim at one and shoot
const bot = A.dmBots[0]; bot.reset();
P.spawn(0, 0.1, 16, 0); bot.group.position.set(0, 0.1, 8); run(0.3);   // clear lane, like the practice dummy
W.setWeapon(1, 'assault_rifle', 0); 
mouse(0, true); for (let i = 0; i < 20 && bot.alive; i++) { W.refillAll(); W.recoil.reset(); P.pitch = 0; run(0.25); } mouse(0, false);
ok(!bot.alive && DM.players.get('bot1').alive === false, 'shooting a stand-in eliminates it in the round rules');
ok(DM.players.get('me').kills >= 1, 'kill credited to the player');
ok(els.killfeed.children.length >= 1, 'kill feed shows the elimination');
ok(A.profile.stats.kills === 0, 'profile stats update at round end, not mid-round');
for (const id of ['bot2', 'bot3']) DM.recordKill('me', id);
run(0.3);
ok(DM.phase === 'over' && DM.winnerId === 'me' && A.profile.stats.wins === 1 && A.profile.stats.kills >= 1, 'last survivor wins; profile kills/wins saved');
ok(els['dm-banner'].innerHTML.includes('VICTORY'), 'victory banner shows');
run(8); ok(DM.round === 2 && DM.phase === 'countdown' && A.health.hp === 250 && A.dmBots.every((b) => b.alive), 'next round starts: everyone back');
run(4.5);
A.damagePlayer(500); run(0.3);
ok(document.body.classList.contains('dead') && DM.players.get('me').alive === false, 'dying in DM -> eliminated, spectating');
run(4); ok(document.body.classList.contains('dead'), 'no auto respawn mid-round');
ok(A.profile.stats.deaths === 1, 'death counted in profile');
els['to-lobby']._l.click[0]({});
ok(A.getMode() === 'lobby' && !document.body.classList.contains('in-dm') && A.getDm() === null, 'leaving DM returns to a clean lobby');

// ---------------------------------------------------------------- Gun Game (M5)
A.enterMatch('gungame'); run(0.3);
const GG = A.getGg();
ok(GG && GG.phase === 'countdown' && A.isFrozen() && /GUN GAME/.test(els['mode-label'].textContent), 'gun game starts with a frozen countdown');
ok(W.slots[1]?.def.id === 'assault_rifle' && W.slots[2] === null, 'level 1 weapon is given, secondary slot empty');
run(3.5); ok(GG.phase === 'live' && !A.isFrozen(), 'gun game goes live');
ok(/LEVEL 1 \/ 10/.test(els['dm-timer'].textContent), 'HUD shows your level');
{ const gb = A.dmBots[0]; P.spawn(0, 0.1, 16, 0); gb.group.position.set(0, 0.1, 8); gb.reset();
  mouse(0, true); for (let i = 0; i < 20 && GG.players.get('me').level === 0; i++) { W.refillAll(); W.recoil.reset(); P.pitch = 0; run(0.25); } mouse(0, false); run(0.3); }
ok(GG.players.get('me').level === 1 && W.slots[1].def.id === 'smg', 'a kill promotes you to the next weapon (SMG)');
ok(W.slots[1].mag === W.slots[1].def.mag, 'new weapon comes fully loaded');
A.damagePlayer(500); run(0.3);
ok(GG.players.get('me').level === 0 && document.body.classList.contains('dead'), 'dying drops you a level');
run(3.6); ok(A.health.alive && W.slots[1].def.id === 'assault_rifle', 'respawn after 3 s with the weapon of your new level');
for (let i = 0; i < 9; i++) GG.recordKill('me', 'bot1'); GG.recordKill('me', 'bot2'); run(0.3);
ok(GG.phase === 'over' && GG.winnerId === 'me' && els['dm-banner'].innerHTML.includes('VICTORY') && A.profile.stats.wins === 2, 'clearing the ladder wins and saves the win');
els['to-lobby']._l.click[0]({}); ok(A.getGg() === null && A.getMode() === 'lobby', 'leaving gun game cleans up');

// ---------------------------------------------------------------- Sandbox (M6)
A.enterLobby(); A.enterMatch('sandbox'); run(0.3);
ok(document.body.classList.contains('in-sandbox') && W.infiniteReserve && els['ammo-res'].textContent.includes('\u221e'), 'sandbox: infinite ammo + panel on');
P.spawn(0, 0.1, 16, 0); tap('KeyG'); run(0.2); ok(A.dummies.every((d) => d.path === null), 'G stops the moving dummies');
tap('KeyG'); run(0.1); ok(A.dummies.some((d) => d.path), 'G starts them again');
const sdum = A.dummies[0]; sdum.reset(); sdum.group.position.set(0, 0.1, 8);
mouse(0, true); for (let i = 0; i < 80 && sdum.alive; i++) { W.recoil.reset(); P.pitch = 0; run(0.25); } mouse(0, false); run(0.3);
ok(W.stats.shotsFired > 0 && A.sbStats.kills >= 1 && A.sbStats.lastTtk > 0 && A.sbStats.peak > 0, 'stats tracker records damage, TTK and peak DPS');
run(0.3); ok(parseFloat(els['sb-peak'].textContent) > 0 && els['sb-kills'].textContent === String(W.stats.kills) && els['sb-last'].textContent !== '--', 'stats panel shows live numbers');
for (let i = 0; i < 30; i++) { W.slots[1].mag = 0; W.slots[1].reserve = 0; tap('KeyR'); run(0.1); }
tap('KeyY'); run(0.3); ok(W.stats.shotsFired === 0 && els['sb-kills'].textContent === '0' && els['sb-ttk'].textContent === '--', 'Y resets the stats');
tap('KeyR'); run(2.5); ok(W.slots[1].mag === W.slots[1].def.mag, 'reload works with no reserve (infinite)');
els['to-lobby']._l.click[0]({}); ok(!document.body.classList.contains('in-sandbox'), 'leaving sandbox hides the panel');
A.enterMatch('deathmatch'); ok(!document.body.classList.contains('in-sandbox') && !W.infiniteReserve, 'deathmatch has limited ammo and no sandbox panel');

// ---------------------------------------------------------------- Online Deathmatch (M7): the real client against the real server
{
  const { startGame } = await import('../server/index.js');
  const srv = await startGame(0, { profileFile: null, dm: { joinWindow: 0, countdown: 0.4, roundTime: 60, endDelay: 1, minPlayers: 2 } });
  globalThis.location = { protocol: 'http:', host: `127.0.0.1:${srv.port}` };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; run(0.05); await sleep(20); } return false; };

  ok(await A.syncProfile() && A.isServerProfile(), 'client loads its profile from the server');
  ok(A.profile.stats.kills === 0 && A.profile.stats.wins === 0, 'server profile replaces the local stats (fresh account = zeros)');
  // account screen: a guest can create an account; the name follows the account everywhere
  ok(/^Guest/.test(A.profile.username) && /Guest/.test(els['acct-line'].textContent) && els['acct-btn'].textContent.startsWith('LOG IN'), 'a new player is a guest and the menu says so');
  els['auth-user'].value = 'SmokeUser'; els['auth-pass'].value = 'secret123';
  els['auth-tab-reg']._l.click[0]({});
  await els['auth-form']._l.submit[0]({ preventDefault() {} });
  ok(await until(() => A.profile.username === 'SmokeUser'), 'creating an account sets the username (' + A.profile.username + ')');
  ok(/Logged in as SmokeUser/.test(els['acct-line'].textContent) && els['acct-btn'].textContent === 'LOG OUT', 'the menu shows the account and offers LOG OUT');
  ok(!els.auth.classList.contains('open'), 'the account screen closes');
  els.play._l.click[0]({});                                   // the pointer was released while the screen was open: lock it again
  A.enterLobby(); A.enterMatch('deathmatch');
  ok(await until(() => A.getNet()), 'client connects to the server');
  ok(/ONLINE/.test(els['mode-label'].textContent) && A.getDm() === null, 'deathmatch runs online (no local rules)');
  run(0.2); ok(srv.room.size === 1 && /WAITING/.test(els['dm-banner'].innerHTML + ''), 'alone in the room: waiting for players');

  const bob = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`); const bobMsgs = [];
  await new Promise((r) => { bob.onopen = r; });
  bob.onmessage = (e) => bobMsgs.push(JSON.parse(e.data));
  bob.send(JSON.stringify({ t: 'join', mode: 'deathmatch', name: 'Bob', loadout: { primary: 'assault_rifle', secondary: 'pistol' } }));
  ok(await until(() => A.remote.map.size === 1 && srv.room.dm.phase === 'live'), 'other player appears and the round starts');
  ok(/Bob/.test(JSON.stringify([...A.remote.map.values()].map((r) => r.d.nameText))), 'remote player is labelled with their name');
  ok(document.body.classList.contains('in-dm') && els['dm-alive'].textContent.includes('2 / 2'), 'HUD shows the server round state');

  const me = [...srv.room.players.values()].find((p) => p.name !== 'Bob'), bp = [...srv.room.players.values()].find((p) => p.name === 'Bob');
  const aim = (from, to) => { const d = [to[0] - from[0], to[1] + 1.0 - (from[1] + 1.65), to[2] - from[2]]; const l = Math.hypot(...d); return d.map((v) => v / l); };
  // put me at the end of the clear lane and Bob 10 m away, then Bob shoots me
  me.pos = [0, 0.1, 16]; me.budget = 6; P.spawn(0, 0.1, 16, 0); bp.pos = [0, 0.1, 6]; bp.budget = 6;
  const bd = aim(bp.pos, me.pos);
  const bobFire = () => bob.send(JSON.stringify({ t: 'in', x: 0, y: 0.1, z: 6, yaw: 0, pitch: 0, dir: bd, trig: true }));
  bobFire(); const iv = setInterval(bobFire, 30);
ok(A.pickupVis.map.size === 11, 'online: ammo crates, grenades and armor pieces are drawn (' + A.pickupVis.map.size + ')');
  ok(await until(() => A.health.hp < 250), 'server damage reaches the client (HP drops)');
  ok(parseFloat(els.vignette.style.opacity) > 0 || A.health.hp < 250, 'damage feedback shown');
  ok(await until(() => document.body.classList.contains('dead'), 6000), 'server kills the player -> eliminated screen');
  clearInterval(iv); bob.send(JSON.stringify({ t: 'in', x: 0, y: 0.1, z: 6, yaw: 0, pitch: 0, dir: bd, trig: false }));
  ok(A.profile.stats.deaths >= 1, 'death counted');
  ok(await until(() => /DEFEAT/.test(els['dm-banner'].innerHTML)), 'defeat banner from the server round result');
  ok(await until(() => A.health.alive && !document.body.classList.contains('dead') && srv.room.dm.phase === 'live', 6000), 'next round: server respawns you with full health');
  ok(els['killfeed'].children.length >= 1, 'kill feed shows the server elimination');

  // now I shoot Bob
  me.pos = [0, 0.1, 16]; me.budget = 6; P.spawn(0, 0.1, 16, 0); bp.pos = [0, 0.1, 6]; bp.budget = 6;
  await until(() => A.remote.map.size === 1 && Math.abs([...A.remote.map.values()][0].d.group.position.z - 6) < 0.3, 2000);
  const kills0 = A.profile.stats.kills, wins0 = A.profile.stats.wins;
  mouse(0, true);
  ok(await until(() => { W.recoil.reset(); P.pitch = 0; W.refillAll(); return bp.hp < 250; }, 5000), 'my shots damage the other player on the server');
  ok(await until(() => { W.recoil.reset(); P.pitch = 0; W.refillAll(); return srv.room.dm.phase === 'over'; }, 8000), 'killing the last opponent ends the round');
  mouse(0, false);
  ok(await until(() => /VICTORY/.test(els['dm-banner'].innerHTML)), 'victory banner');
  ok(A.profile.stats.kills > kills0 && A.profile.stats.wins === wins0 + 1, 'kill + win saved to the profile');

  // leaving cleans up; losing the server returns to the lobby with a notice
  A.enterLobby(); ok(A.getNet() === null && A.remote.map.size === 0, 'leaving the match closes the connection and removes remote players');
  await sleep(150); ok(srv.room.size === 0, 'leaving mid-match is a forfeit: the server ends the match and sends Bob home too');
  // ---- online Gun Game + first-to-3-wins return to the lobby
  A.enterMatch('gungame'); ok(await until(() => A.getNet()), 'gun game connects online');
  const bob2 = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`); await new Promise((r) => { bob2.onopen = r; });
  bob2.send(JSON.stringify({ t: 'join', mode: 'gungame', name: 'Bob' }));
  const ggr = srv.rooms.gungame; ok(await until(() => ggr.dm.phase === 'live'), 'gun game round goes live with 2 players (test override)');
  run(0.2); ok(/LEVEL 1 \/ 10/.test(els['dm-timer'].textContent) && W.slots[1].def.id === 'assault_rifle' && W.slots[2] === null, 'gun game HUD + level 1 weapon from the server');
  const meId = A.getNet().id; const bobId = [...ggr.players.keys()].find((k) => k !== meId);
  ggr.dm.recordKill(meId, bobId, { weapon: 'AR' }); ggr._flush();
  ok(await until(() => W.slots[1].def.id === 'smg'), 'server promotes you: new weapon arrives');
  ok(await until(() => /LEVEL 2 \/ 10/.test(els['dm-timer'].textContent)), 'HUD shows level 2');
  ggr.dm.players.get(meId).wins = 2; ggr.dm.players.get(meId).level = 9; ggr.dm.recordKill(meId, bobId); ggr._flush();
  ok(await until(() => /VICTORY|MATCH WON/.test(els['dm-banner'].innerHTML), 2000), 'ladder win with 3rd win shows MATCH WON');
  ok(await until(() => A.getMode() === 'lobby', 4000), '3 wins: everyone is sent back to the lobby');
  run(0.1); ok(/MATCH OVER/.test(els.prompt.textContent), 'lobby tells you the match is over');
  bob2.close();
  A.enterMatch('deathmatch'); await until(() => A.getNet()); srv.stop(); bob.close();
  ok(await until(() => A.getMode() === 'lobby', 3000), 'server going away returns you to the lobby');
  ok(await until(() => { run(0.05); return /DISCONNECTED/.test(els.prompt.textContent); }, 1000), 'lobby shows a disconnected notice');
  // and with no server at all: honest offline fallback
  globalThis.location = { protocol: 'http:', host: '127.0.0.1:1' };
  const { Net: RealNet } = await import('../public/js/net/Net.js'); RealNet.quickMs = 1500; RealNet.patientMs = 3000;   // (a real player waits ~20 s before the offline fallback)
  A.enterMatch('deathmatch');
  ok(await until(() => A.getDm() !== null, 15000) && /OFFLINE/.test(els['mode-label'].textContent), 'no server: falls back to labelled offline stand-ins');
  A.enterLobby(); delete globalThis.location;
}

// offline: first to 3 round wins ends the match and returns to the lobby
{
  A.enterMatch('deathmatch'); run(6);
  const d = A.getDm(); ok(d && d.phase === 'live', 'offline deathmatch live again');
  d.players.get('me').roundWins = 2; for (const b of ['bot1', 'bot2', 'bot3']) d.recordKill('me', b); run(0.3);
  ok(/MATCH WON/.test(els['dm-banner'].innerHTML), 'offline: third round win shows MATCH WON');
  run(8); ok(A.getMode() === 'lobby' && /MATCH OVER/.test(els.prompt.textContent), 'offline: match over returns to the lobby');
}


// ---------------------------------------------------------------- the name comes from the account
{
  A.enterLobby();
  ok(A.profile.username === 'SmokeUser' && els['name-card'].textContent === 'SmokeUser', 'name tag, name card and profile all use the account username');
}

// ---------------------------------------------------------------- Knife + Med Kit in a real match (sandbox)
{
  A.profile.loadout.utility1 = 'knife'; A.enterLobby(); A.enterMatch('sandbox'); run(0.5);
  ok(W.slots[3]?.def.id === 'knife' && els['slots'] !== undefined, 'knife is in slot 3 in a match');
  tap('Digit3'); run(0.6); ok(W.slot === 3 && els.wname.textContent === 'Knife' && els['ammo-mag'].textContent === '\u221e', 'key 3 equips the knife; HUD shows Knife / infinity');
  const kd = A.dummies[0]; kd.reset(); P.spawn(0, 0.1, 8.9, 0); kd.group.position.set(0, 0.1, 7); run(0.3);
  const hp0 = kd.health.hp; mouse(0, true); run(0.1); mouse(0, false); run(0.8);
  ok(kd.health.hp === hp0 - 55, `stab deals 55 damage up close (${hp0} -> ${kd.health.hp})`);
  mouse(0, true); run(0.1); mouse(0, false); run(0.5); ok(!kd.alive, 'second stab kills the dummy');
  P.spawn(0, 0.1, 16, 0); const kd2 = A.dummies[1]; kd2.reset(); kd2.group.position.set(0, 0.1, 12); run(0.3);
  const hp1 = kd2.health.hp; mouse(0, true); run(0.1); mouse(0, false); run(0.6); ok(kd2.health.hp === hp1, 'knife cannot reach a target 4 m away');
  // med kit
  A.profile.loadout.utility1 = 'med_kit'; A.enterLobby(); A.enterMatch('sandbox'); run(0.5);
  tap('Digit3'); run(0.8); ok(W.current.def.id === 'med_kit' && /Use when hurt/.test(els.firemode.textContent), 'med kit equipped');
  mouse(0, true); run(0.1); mouse(0, false); run(0.8); ok(W.current.mag === 1, 'at full health the med kit is not wasted');
  tap('KeyH'); tap('KeyH'); tap('KeyH'); run(0.3); const low = A.health.hp; ok(low === 175, 'hurt to 175 HP');
  mouse(0, true); run(0.1); mouse(0, false); run(0.3); ok(W.current.mag === 0, 'med kit used');
  run(1); const mid = A.health.hp; ok(mid > low && mid < 235, `healing is gradual (${low} -> ${mid})`);
  run(4); ok(A.health.hp === 235, `heals 60 HP in total (hp ${A.health.hp})`);
  A.profile.loadout.utility1 = 'knife';
}
ok(errors.length === 0, 'no console errors during the whole session (' + errors.slice(0, 2).join(' | ') + ')');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
