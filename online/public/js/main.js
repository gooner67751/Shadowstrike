// SHADOWSTRIKE client bootstrap + game loop (M2: combat).
import { SkinsUI } from './ui/SkinsUI.js';
import { ACHIEVEMENTS, getSkin } from '../../shared/cosmetics.js';
import { Chat } from './ui/Chat.js';
import * as THREE from 'three';
import { GameRenderer } from './core/Renderer.js';
import { Input } from './core/Input.js';
import { PlayerController, PLAYER } from './player/PlayerController.js';
import { buildTestArena, MAP_NAMES } from './world/TestArena.js';
import { WeaponManager } from './combat/WeaponManager.js';
import { Effects } from './combat/Effects.js';
import { ViewModel } from './combat/ViewModel.js';
import { Dummy } from './combat/Dummy.js';
import { Health } from './combat/Health.js';
import { HUD } from './ui/HUD.js';
import { Sfx } from './audio/Sfx.js';
import { loadSettings } from './settings/Settings.js';
import { SettingsUI, toggleFullscreen } from './settings/SettingsUI.js';
import { buildLobby } from './world/Lobby.js';
import { loadProfile, saveProfile, getToken, fetchServerProfile, fetchLeaderboard, pushPrefs, setToken, registerAccount, loginAccount, logoutAccount } from './profile/Profile.js';
import { LoadoutUI } from './ui/LoadoutUI.js';
import { PRIMARIES, SECONDARIES, DEFAULT_LOADOUT } from '../../shared/weapons.js';
import { Deathmatch, assignSpawns } from '../../shared/modes/Deathmatch.js';
import { GunGame, GG_LADDER } from '../../shared/modes/GunGame.js';
import { getWeapon, ggWeapon } from '../../shared/weapons.js';
import { SandboxStats } from '../../shared/sandboxStats.js';
import { showScoreboard } from './ui/Scoreboard.js';
import { setupGuide } from './ui/Guide.js';
import { Vote } from './ui/Vote.js';
import { TeamHud } from './ui/TeamHud.js';
import { Feedback } from './ui/Feedback.js';
import { DmHud } from './ui/DmHud.js';
import { Net } from './net/Net.js';
import { RemotePlayers } from './net/RemotePlayers.js';
import { PickupVisuals } from './world/PickupVisuals.js';
import { GrenadeFx } from './combat/GrenadeFx.js';
import { grappleHit } from '../../shared/combat.js';
import { Spectator } from './net/Spectate.js';
import { GrenadeSystem } from '../../shared/projectiles.js';
import { MAX_HP } from '../../shared/pickups.js';

const MAX_STEP = 1 / 120;   // physics substep (prevents tunneling at low FPS)
const MAX_FRAME = 0.1;      // clamp huge frame gaps (tab switches)
let BASE_FOV = 80;
const RESPAWN_SECONDS = 3;

const $ = (id) => document.getElementById(id);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (t) => t * t * (3 - 2 * t);

try {
  const canvas = $('game');
  const gfx = new GameRenderer(canvas);
  const input = new Input(canvas);
  const arena = buildTestArena(gfx.scene);
  arena.world.bounds = { half: arena.half, ceil: 28 };   // same limits the server enforces
  const player = new PlayerController(arena.world);
  const hud = new HUD(); hud.setArmor(0);
  const sfx = new Sfx();
  const feedback = new Feedback(sfx);
  // ---- player settings (sensitivity, keybinds, FOV, volume), saved in this browser ----
  let settings = loadSettings();
  const applySettings = (s) => {
    settings = s; input.setBinds(s.binds); input.sensitivity = 0.0022 * s.sens;
    BASE_FOV = s.fov; sfx.setVolume(s.volume);
  };
  const fx = new Effects(gfx.scene);
  const vm = new ViewModel();
  gfx.onResize = (a) => vm.resize(a);
  vm.resize(gfx.camera.aspect);

  const dummies = arena.dummies.map((d) => new Dummy(gfx.scene, { ...d, facing: Math.PI }));
  const health = new Health(MAX_HP);
  const me = { name: 'player' };   // identity used so you can never shoot yourself

  // ---------------------------------------------------------------- combat wiring
  const muzzleCam = new THREE.Vector3(), muzzleWorld = new THREE.Vector3(), tmpDir = new THREE.Vector3();
  const hooks = {
    onShot: ({ def, rays, adsT, push }) => {
      if (push > 0) { gfx.camera.getWorldDirection(tmpDir); player.addPush([tmpDir.x, tmpDir.y, tmpDir.z], push); }
      vm.getMuzzleCameraPos(muzzleCam);
      muzzleWorld.copy(muzzleCam);
      gfx.camera.localToWorld(muzzleWorld);
      if (def.ads.scope && adsT > 0.85) muzzleWorld.copy(gfx.camera.position).add(new THREE.Vector3(0, -0.15, 0));
      for (const { hit } of rays) {
        if (!def.melee) fx.tracer(muzzleWorld, hit.point, def.pellets > 1 ? { width: 0.008, len: 4 } : {});
        if (hit.type === 'world') fx.impactWorld(hit.point, hit.normal);
        else if (hit.type === 'target') fx.impactFlesh(hit.point, hit.normal);
      }
      if (def.melee) sfx.slash(); else sfx.shoot(def.sound);
      vm.onFire(def, adsT);
    },
    onHeal: (def) => {
      sfx.heal(); vm.onFire(def, 0);
      if (!net) { healLeft = def.heal.total; healRate = def.heal.total / def.heal.time; }   // online, the server does the healing
    },
    onHit: ({ target, point, damage, head, killed }) => {
      if (net) return;      // online: hit markers / numbers come from the server's confirmation, not from the local prediction
      if (mode === 'match' && !dm && !gg && !net) sbStats.record(target, damage, killed, head, last);
      if (gg && killed && target.id) { if (gg.recordKill(ME_ID, target.id, { weapon: weapons.current?.def.name, headshot: head })) dmKills++; }
      if (dm && killed && target.id) { if (dm.recordKill(ME_ID, target.id, { weapon: weapons.current?.def.name, headshot: head })) dmKills++; }
      hud.hitMarker(head, killed);
      fx.damageNumber(point, damage, { head, killed });
      sfx.hit(head, killed);
    },
    onThrow: ({ def, kind, origin, dir, power }) => {
      sfx.throwGrenade(); vm.onFire(def, 0);
      if (!net) grenadeSim.throw('me', kind, origin, dir, power);          // online, the server throws it (and tells everyone)
    },
    onBounce: ({ def, origin, dir }) => { if (!net) grenadeSim.shoot('me', origin, dir, { ...def.bounce, damage: def.damage, headMult: def.headMult }); },   // online, the server fires it
    onGrapple: ({ def, origin, dir }) => {
      vm.onFire(def, 0);
      const hit = grappleHit(arena.world, weapons.targets, net ? gren.lastList : grenadeSim.list(), origin, dir, def.grapple.range, me);   // walls, floor, players and grenades
      if (!hit) { sfx.empty(); return; }
      player.startGrapple(hit.point, hit.normal, def.grapple); sfx.grapple();   // the server runs the same raycast and allows the fast pull
    },
    onEmpty: () => sfx.empty(),
    onReloadStart: (def) => sfx.reload(def),
    onShell: () => sfx.shell(),
    onSwitch: (def, slot, initial) => {
      vm.setWeapon(def);
      if (def) vm.equip(def.equipTime);
      if (!initial) sfx.switchWeapon();
    },
  };
  // ---- grenades (offline modes simulate them here; online the server does) ----
  const matchScene = gfx.scene;
  const gren = new GrenadeFx(matchScene);
  const grenadeSim = new GrenadeSystem({
    world: arena.world,
    getTargets: () => {
      gfx.camera.getWorldDirection(tmpDir);
      return [{ id: 'me', pos: player.pos, alive: health.alive, dir: [tmpDir.x, tmpDir.y, tmpDir.z] },
        ...weapons.targets.map((t, i) => ({ id: 't' + i, pos: [t.group.position.x, t.group.position.y, t.group.position.z], alive: !!t.alive && t.group.visible !== false }))];
    },
    hooks: {
      damage: (id, amount, ownerId, kind) => {
        if (id === 'me') { damagePlayer(amount, last); return; }
        const t = weapons.targets[+id.slice(1)]; if (!t) return;
        const res = t.takeDamage(amount, { source: me, weapon: kind, now: last });
        hooks.onHit({ target: t, point: [t.group.position.x, t.group.position.y + 1, t.group.position.z], damage: res.dealt ?? amount, head: false, killed: !!res.killed });
      },
      impulse: (id, v) => { if (id === 'me') player.addImpulse(v); },
      pull: (id, g, max, speed) => { if (id === 'me') player.startPull(g, max, speed); },
      push: (id, g, dist, speed) => { if (id === 'me') player.startShove(g, dist, speed); },
      flash: (id, s) => { if (id === 'me') hud.blind(s); },
      boom: (b) => { gren.boom(b); sfx.boom(b.kind, 1 - Math.hypot(b.pos[0] - player.pos[0], b.pos[2] - player.pos[2]) / 45); },
    },
  });
  let healLeft = 0, healRate = 0;      // Med Kit (offline modes): HP still to restore, per second
  const weapons = new WeaponManager({ world: arena.world, targets: dummies, owner: me, hooks });
  weapons.setLoadout(DEFAULT_LOADOUT, performance.now() / 1000);

  // ---------------------------------------------------------------- player state
  let dead = false, deathAt = 0, deathT = 0, netDash = false;
  const spec = new Spectator(), specTmp = new THREE.Vector3();
  const othersKnown = () => [...remote.map.keys()], othersAlive = () => [...remote.map.values()].filter((r) => r.d.alive).map((r) => r.id);
  let specShown = null, specLmb = false, specRmb = false;
  for (const [id, dir] of [['spec-prev', -1], ['spec-next', 1]]) $(id).addEventListener('click', (e) => { e.stopPropagation(); if (dead && net) { spec.cycle(dir, net.id, othersAlive()); specShown = null; } });
  /** Online deathmatch: a dead player follows their killer (then the killer's killer...) in a chase view. */
  function spectateCam() {
    if (!dead || !net) { specShown = null; return; }
    spec.ensure(net.id, othersKnown(), othersAlive());
    const r = spec.target && remote.map.get(spec.target);
    $('specbar').classList.toggle('can', !!r); if (!r) return;
    const g = r.d.group.position, yaw = r.tyaw ?? 0, back = [Math.sin(yaw), Math.cos(yaw)];
    const head = [g.x, g.y + (r.d.crouch ? 1.2 : 1.6), g.z];
    let dist = 3.4; const hit = arena.world.raycast(head, [back[0], 0.25, back[1]], dist); if (hit && hit.dist < dist) dist = Math.max(0.6, hit.dist - 0.3);
    gfx.camera.position.set(head[0] + back[0] * dist, head[1] + 0.25 * dist, head[2] + back[1] * dist);
    gfx.camera.lookAt(head[0], head[1] - 0.1, head[2]);
    if (specShown !== spec.target) { specShown = spec.target; $('spec-name').textContent = r.d.nameText || 'Player'; }
  }
  const view = { pitch: 0, yaw: 0, roll: 0, y: 0 };   // extra camera offsets (recoil is added on top)
  let flinchRoll = 0, flinchPitch = 0;

  function spawnPlayer() {
    const sp = arena.spawnPoints[0];
    player.spawn(sp.x, sp.y, sp.z, sp.yaw);
  }
  spawnPlayer();

  // ---------------------------------------------------------------- lobby <-> match
  // The lobby is its own scene + collision world. Portals send you to a match; the pause menu sends you back.
  // All three modes use the same arena. Deathmatch / Gun Game play online when a server is reachable.
  const profile = loadProfile();
  const lobbyScene = new THREE.Scene();
  const lobby = buildLobby(lobbyScene, { loadout: profile.loadout, username: profile.username, stats: profile.stats });
  const MODES = {
    teams: { name: 'TEAM BATTLE', note: 'two teams, last team standing' },
    deathmatch: { name: 'DEATHMATCH', note: 'offline practice with stand-in targets' },
    gungame: { name: 'GUN GAME', note: 'offline practice with stand-in targets' },
    sandbox: { name: 'SANDBOX', note: 'infinite ammo, free weapon swaps, live damage stats' },
  };
  let mode = 'lobby', nearSpot = null;

  // ---- Deathmatch (M4) ----
  // Rules live in shared/modes/Deathmatch.js (pure, server-ready). Until real players exist (M7) the opponents are
  // stationary stand-in dummies: they do NOT move or shoot. They only exist so rounds, kills and spawns can be played.
  const dmHud = new DmHud();
  const teamHud = new TeamHud();
  const vote = new Vote({ release: () => document.exitPointerLock?.(), resume: () => input.requestLock() });
  dmHud.streaks.onAnnounce = (level) => sfx.streak(level);
  setupGuide();
  const DM_BOTS = 3;
  const dmBots = Array.from({ length: DM_BOTS }, (_, i) => {
    const b = new Dummy(matchScene, { x: 0, z: 0, facing: Math.PI });
    b.health.max = b.health.hp = MAX_HP;
    b.respawnDelay = Infinity;     // they come back only when the next round starts
    b.group.visible = false; b.id = 'bot' + (i + 1); b.name = 'Stand-in ' + (i + 1);
    return b;
  });
  // ---- Sandbox (M6) ----
  const sbStats = new SandboxStats();
  const dummyPaths = dummies.map((d) => d.path);
  let dummiesMove = true;
  const f1 = (n) => (n == null ? '--' : n.toFixed(1)), f2 = (n) => (n == null ? '--' : n.toFixed(2) + 's');
  function sandboxPanel(now) {
    const st = weapons.stats, w = weapons.current;
    const set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
    set('sb-weapon', w ? w.def.name : '--');
    set('sb-dps', f1(sbStats.dps(now))); set('sb-peak', f1(sbStats.peak));
    const lh = sbStats.lastHit; set('sb-last', lh ? `${Math.round(lh.damage)}${lh.head ? ' HEAD' : ''}${lh.killed ? ' KILL' : ''}` : '--');
    set('sb-ttk', f2(sbStats.lastTtk)); set('sb-best', f2(sbStats.bestTtk));
    set('sb-acc', `${st.shotsFired} / ${st.shotsHit}` + (st.shotsFired ? ` (${Math.round(100 * st.shotsHit / st.shotsFired)}%)` : ''));
    set('sb-dmg', String(Math.round(st.damage))); set('sb-hb', `${Math.round(st.headDamage)} / ${Math.round(st.bodyDamage)}`);
    set('sb-kills', String(st.kills));
  }
  function sandboxReset() { weapons.resetStats(); sbStats.reset(); }
  function setDummiesMove(on) { dummiesMove = on; dummies.forEach((d, i) => { d.path = on ? dummyPaths[i] : null; if (!on) { d.group.position.x = d.home.x; d.group.position.z = d.home.z; } }); }

  let dm = null, gg = null, dmFrozen = false, dmKills = 0, pendingLobby = null;
  const wname = (id) => getWeapon(id).name;
  const GG_NAMES = Object.fromEntries(GG_LADDER.map((id) => [id, wname(id).toUpperCase()]));
  const ME_ID = 'me';

  function dmStartRound(now) {
    const ids = [ME_ID, ...dmBots.map((b) => b.id)];
    const spawns = assignSpawns(ids, arena.dmSpawns);
    const sp = spawns.get(ME_ID);
    player.spawn(sp.x, sp.y, sp.z, sp.yaw);
    dead = false; deathT = 0; healLeft = 0; health.reset(); hud.setDead(false);
    weapons.setLoadout(profile.loadout, now); weapons.recoil.reset();
    dmBots.forEach((b) => {
      const s = spawns.get(b.id);
      b.group.position.set(s.x, s.y, s.z); b.home = { x: s.x, y: s.y, z: s.z };
      b.group.rotation.y = s.yaw + Math.PI;    // face the middle (dummy front is +z)
      b.group.visible = true; b.reset();
    });
  }

  // Gun Game: the weapon is dictated by your ladder level; slot 2 stays empty.
  function ggGiveWeapon(now) {
    const id = gg.weaponFor(ME_ID);
    weapons.setWeapon(1, id, now); weapons.setWeapon(2, null, now);
    if (weapons.slot !== 1) weapons.switchTo(1, now);
    weapons.refillAll();
  }
  function ggStartMatch(now) {
    const spawns = assignSpawns([ME_ID, ...dmBots.map((b) => b.id)], arena.dmSpawns);
    const sp = spawns.get(ME_ID);
    player.spawn(sp.x, sp.y, sp.z, sp.yaw);
    dead = false; deathT = 0; health.reset(); hud.setDead(false);
    weapons.setLoadout({ primary: gg.weaponFor(ME_ID), secondary: null }, now); weapons.recoil.reset();
    dmBots.forEach((b) => {
      const s = spawns.get(b.id);
      b.group.position.set(s.x, s.y, s.z); b.home = { x: s.x, y: s.y, z: s.z };
      b.group.rotation.y = s.yaw + Math.PI; b.group.visible = true; b.reset();
    });
  }
  function ggEvents(events, now) {
    for (const e of events) {
      if (e.type === 'countdown') { ggStartMatch(now); dmFrozen = true; }
      else if (e.type === 'start') { dmFrozen = false; sfx.respawn(); }
      else if (e.type === 'seriesEnd') seriesWinner = e.winnerName;
      else if (e.type === 'seriesOver') pendingLobby = `MATCH OVER - ${seriesWinner ?? 'SOMEONE'} REACHED 3 WINS`;
      else if (e.type === 'elimination') {
        dmHud.feed(e, ME_ID);
        if (e.killerId === ME_ID) { ggGiveWeapon(now); }
      } else if (e.type === 'matchEnd') {
        const won = e.winnerId === ME_ID;
        profile.stats.kills += dmKills; if (won) profile.stats.wins++; else profile.stats.losses++;
        profile.stats.xp += dmKills * 10 + (won ? 50 : 10);
        dmKills = 0; saveProfile(profile);
      }
    }
  }

  function dmEvents(events, now) {
    for (const e of events) {
      if (e.type === 'roundCountdown') { dmStartRound(now); dmFrozen = true; }
      else if (e.type === 'roundStart') { dmFrozen = false; sfx.respawn(); }
      else if (e.type === 'seriesEnd') seriesWinner = e.winnerName;
      else if (e.type === 'seriesOver') pendingLobby = `MATCH OVER - ${seriesWinner ?? 'SOMEONE'} REACHED 3 WINS`;
      else if (e.type === 'elimination') dmHud.feed(e, ME_ID);
      else if (e.type === 'roundEnd') {
        const won = e.winnerId === ME_ID, draw = e.winnerId == null;
        profile.stats.kills += dmKills;
        if (!draw) { if (won) profile.stats.wins++; else profile.stats.losses++; }
        profile.stats.xp += dmKills * 10 + (won ? 50 : 10);   // simple placeholder-free award: 10 per kill, 50 win / 10 participation
        dmKills = 0;
        saveProfile(profile);
      }
    }
  }

  // ---- loadout screen (opened at the loadout station) ----
  let loadoutOpen = false, loadoutTargetYaw = 0;
  const loadoutUI = new LoadoutUI({ slots: $('lo-slots'), options: $('lo-options'), note: $('lo-note') }, profile,
    (lo) => { saveProfile(profile); lobby.setLoadout(lo); pushPrefs(profile); });
  // Your name comes from your account (or is a random Guest name); it cannot be edited in the game.

  function openLoadout() {
    loadoutOpen = true; loadoutUI.open();
    const st = lobby.stations.loadout;
    loadoutTargetYaw = Math.atan2(-(st.x - player.pos[0]), -(st.z - player.pos[2])) - 0.3;   // pedestal sits left of the panel
    document.body.classList.add('loadout-open');
    setPrompt('');
    document.exitPointerLock?.();
  }
  function closeLoadout(relock) {
    loadoutOpen = false;
    document.body.classList.remove('loadout-open');
    if (relock) { sfx.init(); input.requestLock(); }
  }
  $('lo-close').addEventListener('click', () => closeLoadout(true));
  document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && loadoutOpen) closeLoadout(false); });

  // ---- server-side profile: the server's copy (name, loadout, stats) replaces the local one when reachable ----
  let serverProfile = false, ratingNote = '';
  const seriesLabel = () => (netMode === 'gungame' ? 'LADDERS' : 'ROUNDS');
  async function refreshLeaderboard() { const lb = await fetchLeaderboard(); lobby.setLeaderboard(lb); }
  // ---- accounts: log in / create account / log out (the server keeps the account, so it works on any device) ----
  let isGuest = true, authMode = 'login';
  const authEl = $('auth'), authUser = $('auth-user'), authPass = $('auth-pass'), authErr = $('auth-error'), authGo = $('auth-go');
  function renderAcct() {
    $('acct-line').textContent = isGuest ? `Guest: ${profile.username} (not rated, not on the leaderboard)` : `Logged in as ${profile.username}`;
    $('acct-btn').textContent = isGuest ? 'LOG IN / CREATE ACCOUNT' : 'LOG OUT';
  }
  function setAuthMode(m) {
    authMode = m; authErr.textContent = '';
    $('auth-tab-login').classList.toggle('on', m === 'login'); $('auth-tab-reg').classList.toggle('on', m === 'reg');
    authGo.textContent = m === 'login' ? 'LOG IN' : 'CREATE ACCOUNT';
    authPass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('auth-hint').textContent = m === 'login' ? 'Use the username and password you created.' : '3-16 letters, numbers or _  \u00b7  password 6+ characters. Your guest stats are kept.';
  }
  // ---- Live chat: goes to whatever you are connected to (the lobby, or the match / party you are in) ----
  const chat = new Chat({
    root: $('chat'), log: $('chat-log'), input: $('chat-input'),
    send: (text) => { const c = net || lobbyNet; if (!c) return false; c.send({ t: 'chat', text }); return true; },
    canOpen: () => !loadoutOpen,
    onOpen: () => { input.keys.clear(); input.mouseButtons.clear(); },
    onClose: () => { input.keys.clear(); },
  });

  const isDev = () => Array.isArray(profile.tags) && profile.tags.includes('DEV');

  // ---- Skins & tags ----
  const skinsUI = new SkinsUI({ root: $('skins'), grid: $('skins-grid'), tagsEl: $('skins-tags'), close: $('skins-close'), profile,
    onEquip: () => { saveProfile(profile); pushPrefs(profile); } });
  $('skins-open').addEventListener('click', (e) => { e.stopPropagation(); document.exitPointerLock?.(); skinsUI.show(); });

  // ---- Private party panel ----
  const partyEl = $('party'), partyCode = $('party-code'), partyErr = $('party-error');
  function showParty() { partyErr.textContent = ''; partyEl.classList.add('open'); document.exitPointerLock?.(); try { partyCode.focus(); } catch { /* ignore */ } }
  function hideParty() { partyEl.classList.remove('open'); }
  partyCode.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('party-join').click(); });
  partyCode.addEventListener('keyup', (e) => e.stopPropagation());
  $('party-open').addEventListener('click', (e) => { e.stopPropagation(); showParty(); });
  $('party-close').addEventListener('click', hideParty);
  const hostParty = (id) => { hideParty(); sfx.init(); pendingParty = 'new'; enterMatch(id, performance.now() / 1000); };
  $('party-host-dm').addEventListener('click', () => hostParty('deathmatch'));
  $('party-host-gg').addEventListener('click', () => hostParty('gungame'));
  $('party-join').addEventListener('click', async () => {
    const code = partyCode.value.trim().toUpperCase(); partyErr.textContent = '';
    if (code.length !== 5) { partyErr.textContent = 'Codes are 5 characters.'; return; }
    try {
      const r = await fetch(`${Net.httpBase()}/api/party?code=${encodeURIComponent(code)}`);
      if (r.status === 404) { partyErr.textContent = 'No party with that code.'; return; }
      if (!r.ok) { partyErr.textContent = 'Too many tries. Wait a minute.'; return; }
      const info = await r.json();
      if (info.size >= info.max) { partyErr.textContent = 'That party is full.'; return; }
      hideParty(); sfx.init(); pendingParty = code; enterMatch(info.mode, performance.now() / 1000);
    } catch { partyErr.textContent = 'Could not reach the server.'; }
  });
  function showAuth(m = 'login') { setAuthMode(m); authEl.classList.add('open'); document.exitPointerLock?.(); try { authUser.focus(); } catch { /* ignore */ } }
  function hideAuth() { authEl.classList.remove('open'); authPass.value = ''; }
  for (const el of [authUser, authPass]) { el.addEventListener('keydown', (e) => e.stopPropagation()); el.addEventListener('keyup', (e) => e.stopPropagation()); }
  $('auth-tab-login').addEventListener('click', () => setAuthMode('login'));
  $('auth-tab-reg').addEventListener('click', () => setAuthMode('reg'));
  async function afterAuthChange() { await syncProfile(); renderAcct(); refreshLeaderboard(); if (mode === 'lobby') startLobbyNet(); }
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault(); sfx.init(); authErr.textContent = ''; authGo.disabled = true;
    const r = await (authMode === 'login' ? loginAccount : registerAccount)(authUser.value.trim(), authPass.value);
    authGo.disabled = false;
    if (r.error) { authErr.textContent = r.error; return; }
    setToken(r.token); hideAuth(); try { sessionStorage.removeItem('as.guest'); } catch { /* ignore */ }
    await afterAuthChange();
  });
  $('auth-guest').addEventListener('click', () => { try { sessionStorage.setItem('as.guest', '1'); } catch { /* ignore */ } hideAuth(); });
  $('acct-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (mode !== 'lobby') { $('acct-line').textContent = 'Return to the lobby first (leaving a match counts as a loss).'; return; }
    if (isGuest) { showAuth('login'); return; }
    await logoutAccount(); await afterAuthChange(); showAuth('login');
  });
  let askedAuth = false;

  async function syncProfile() {
    const sp = await fetchServerProfile(profile);
    if (!sp) return false;
    profile.username = sp.username; isGuest = sp.guest !== false; renderAcct();
    Object.assign(profile.loadout, sp.loadout); Object.assign(profile.stats, sp.stats);
    if (Number.isFinite(sp.rating)) { profile.rating = sp.rating; profile.games = sp.games || 0; }
    profile.peak = Number.isFinite(sp.peak) ? sp.peak : profile.rating; profile.skin = sp.skin || 'default'; profile.ach = sp.ach || {}; profile.tags = sp.tags || [];
    saveProfile(profile); serverProfile = true;
    if (isGuest && !askedAuth) { askedAuth = true; let g = false; try { g = !!sessionStorage.getItem('as.guest'); } catch { /* ignore */ } if (!g) showAuth('login'); }
    if (mode === 'lobby') { lobby.setStats(profile.stats, profile.rating, profile.games); lobby.setLoadout(profile.loadout); lobby.setUsername(profile.username); $('name-card').textContent = profile.username; }
    return true;
  }
  syncProfile();

  function setPrompt(text) {
    const el = $('prompt');
    el.textContent = text || '';
    el.classList.toggle('on', !!text);
  }

  // ---- other players in the lobby (a social room on the server; offline you just see the empty lobby) ----
  const lobbyRemote = new RemotePlayers(lobbyScene);
  let lobbyNet = null, lobbyGen = 0, lobbySendT = 0;
  let idleOut = false;   // removed for inactivity (or replaced): wait for the player before reconnecting
  const comeBack = () => { if (idleOut && mode === 'lobby') { idleOut = false; startLobbyNet(); } };
  window.addEventListener('keydown', comeBack); window.addEventListener('mousedown', comeBack);
  function stopLobbyNet() { lobbyGen++; if (lobbyNet) lobbyNet.close(); lobbyNet = null; lobbyRemote.clear(); }
  function startLobbyNet() {
    stopLobbyNet(); const gen = lobbyGen; let n;
    try { n = new Net(); } catch { return; }
    n.on('lobby', (m) => lobbyRemote.sync(m.players, n.id));
    let said = false;
    n.connectRetry({ mode: 'lobby', name: profile.username, loadout: profile.loadout, token: getToken() }, {
      stillWanted: () => gen === lobbyGen && mode === 'lobby',
      onStatus: (attempt, secs, slow) => { if (!said && (slow || secs > 6)) { said = true; chat.notice('CONNECTING... THE FREE SERVER SLEEPS WHEN IDLE AND CAN TAKE UP TO A MINUTE TO WAKE UP.'); } },
    }).then((w) => {
      if (gen !== lobbyGen || mode !== 'lobby') { n.close(); return; }
      lobbyNet = n; idleOut = false;
      for (const why of ['kicked', 'replaced']) n.on(why, () => { idleOut = true; lobbyNet = null; lobbyRemote.clear(); n.close(); chat.system(why === 'kicked' ? 'REMOVED FOR BEING INACTIVE. PRESS ANY KEY TO REJOIN.' : 'THIS TAB JOINED AGAIN ELSEWHERE.'); });
      if (!serverProfile) syncProfile(); lobbyRemote.sync(w.players || [], n.id); chat.myId = n.id; n.on('chat', (m) => chat.receive(m)); chat.notice('LOBBY CHAT: EVERYONE IN THE LOBBY SEES WHAT YOU TYPE. PRESS ENTER TO TALK.');
      n.on('close', () => { if (lobbyNet === n) { lobbyNet = null; lobbyRemote.clear(); setTimeout(() => { if (mode === 'lobby' && !lobbyNet) startLobbyNet(); }, 3000); } });
    }).catch(() => { if (gen === lobbyGen && mode === 'lobby') { chat.notice(`CAN'T REACH THE ONLINE LOBBY (${Net.diagText()}). RETRYING...`); setTimeout(() => { if (gen === lobbyGen && mode === 'lobby' && !lobbyNet) startLobbyNet(); }, 8000); } });
  }

  function enterLobby() {
    stopOnline();
    mode = 'lobby'; nearSpot = null; dead = false; deathT = 0; gren.clear(); grenadeSim.clear(); player.cancelGrapple?.();
    dm = null; gg = null; dmFrozen = false; dmKills = 0; dmHud.show(false); dmBots.forEach((b) => { b.group.visible = false; }); dummies.forEach((d) => { d.group.visible = true; });
    loadoutOpen = false; document.body.classList.remove('loadout-open');
    gfx.scene = lobbyScene; lobbyScene.add(gfx.camera);
    player.world = lobby.world;
    player.spawn(lobby.spawn.x, lobby.spawn.y, lobby.spawn.z, lobby.spawn.yaw);
    gfx.camera.fov = BASE_FOV; gfx.camera.updateProjectionMatrix();
    lobby.setStats(profile.stats, profile.rating, profile.games); lobby.setLoadout(profile.loadout); lobby.setUsername(profile.username);
    refreshLeaderboard(); startLobbyNet();
    document.body.classList.add('in-lobby'); document.body.classList.remove('in-match', 'dead', 'scoped', 'in-sandbox');
    $('name-card').textContent = profile.username; renderAcct();
    setPrompt('');
  }

  // ---- Online Deathmatch (M7): the server owns rules, health, ammo and hit detection ----
  let netMode = 'deathmatch', seriesWinner = null;
  let net = null, netGen = 0, netTimer = 0, onlineState = null, netReload = false, netNotice = '', netNoticeUntil = 0;
  const remote = new RemotePlayers(matchScene);
  const pickupVis = new PickupVisuals(matchScene);
  const netDir = [0, 0, -1];

  function startOfflineGg(now, why) {
    weapons.targets = dmBots;
    dmBots.forEach((b) => { b.respawnDelay = 2.5; });   // stand-ins get back up shortly after being shot
    gg = new GunGame();
    gg.addParticipant(ME_ID, profile.username);
    dmBots.forEach((b) => gg.addParticipant(b.id, b.name));
    ggEvents(gg.update(0), now);
    $('mode-label').textContent = `${MODES.gungame.name}  -  OFFLINE (${why}) - stand-in targets, no AI`;
  }

  function startOfflineDm(now, why) {
    weapons.targets = dmBots;
    dm = new Deathmatch();
    dm.addParticipant(ME_ID, profile.username);
    dmBots.forEach((b) => dm.addParticipant(b.id, b.name));
    dmEvents(dm.update(0), now);
    $('mode-label').textContent = `${MODES.deathmatch.name}  -  OFFLINE (${why}) - stand-in targets, no AI`;
  }

  function stopOnline() {
    if (net) net.close();
    vote.reset(); teamHud.reset();
    // nothing from this match may follow the player out of it
    summary = null; ratingNote = ''; netReload = false; netDash = false; hud.blindT = 0; hud.setDead(false); spec.reset();
    net = null; onlineState = null; netGen++; remote.clear(); remote.targets.length = 0; pickupVis.clear(); hud.setArmor(0); gren.clear(); grenadeSim.clear();
  }

  let summary = null;          // scoreboard rows sent by the server when a match ends
  let pendingParty = null;      // 'new' or a CODE while a private party is being hosted / joined
  function startOnline(now, which = 'deathmatch') {
    const party = pendingParty; pendingParty = null;
    const gen = ++netGen;
    const offline = (why) => {
      if (which !== 'teams') { (which === 'gungame' ? startOfflineGg : startOfflineDm)(performance.now() / 1000, why); return; }
      enterLobby(); netNotice = `TEAM BATTLE NEEDS THE ONLINE SERVER (${why}). TRY AGAIN IN A MINUTE.`; netNoticeUntil = last + 8;
    };
    let n;
    try { n = new Net(); } catch (e) { offline('no network'); return; }
    netMode = which;
    weapons.targets = remote.targets; dmFrozen = true;
    $('mode-label').textContent = `${MODES[which].name}  -  connecting to server...`;
    n.connectRetry({ mode: which, name: profile.username, loadout: profile.loadout, token: getToken(), ...(party ? { party, partySize: Number($('party-size').value) } : {}) }, {
      stillWanted: () => gen === netGen,
      onStatus: (attempt, secs, slow) => { $('mode-label').textContent = `${MODES[which].name}  -  ${slow ? 'WAKING UP THE SERVER (FREE HOSTING SLEEPS WHEN IDLE)' : 'CONNECTING'}... ${secs}s`; },
    }).then((w) => {
      if (gen !== netGen || mode !== 'match') { n.close(); return; }
      net = n; onlineState = w.state; dmFrozen = w.state.phase === 'countdown';
      $('mode-label').textContent = `${MODES[which].name}  -  ${party ? 'PARTY' : 'ONLINE'}${n.transport === 'http' ? ' (COMPAT MODE)' : ''}`;
      if (n.transport === 'http') hud.toast('YOUR NETWORK BLOCKS WEBSOCKETS: USING COMPATIBILITY MODE (A BIT LAGGIER)', 4000);
      arena.setMap(w.map || 0, w.scale || 1);
      wireNet(n); chat.myId = n.id; n.on('chat', (m) => chat.receive(m)); chat.notice(`${party ? 'PARTY' : MODES[which].name} CHAT: EVERYONE IN THIS ROOM SEES IT. PRESS ENTER TO TALK.`);
      remote.sync(w.players, n.id); pickupVis.sync(w.pickups || []);
    }).catch((e) => {
      if (gen !== netGen || mode !== 'match') return;
      if (e && e.message === 'noparty') { enterLobby(); hud.toast('NO PARTY WITH THAT CODE (IT MAY HAVE ENDED)', 3500); return; }
      if (e && e.message === 'busy') { enterLobby(); hud.toast('TOO MANY PARTIES RIGHT NOW. TRY AGAIN SOON', 3500); return; }
      if (party) { enterLobby(); hud.toast('COULD NOT REACH THE SERVER FOR A PARTY', 3500); return; }
      if (e && e.message === 'full') { enterLobby(); hud.toast('THAT MATCH IS FULL', 3000); return; }
      dmFrozen = false; offline(`server unreachable: ${Net.diagText()}`);
    });
  }

  function wireNet(n) {
    const t = () => last;
    n.on('spawn', (m) => {
      player.spawn(m.x, m.y, m.z, m.yaw);
      dead = false; deathT = 0; healLeft = 0; health.reset(); hud.setDead(false); spec.reset();
      weapons.setLoadout(m.loadout, t()); weapons.recoil.reset();
    });
    n.on('spectate', (msg) => { dead = true; deathAt = t(); deathT = 0; spec.start(null, n.id, othersKnown(), othersAlive()); hud.setDead(true, 0, msg?.why || 'JOINED MID-ROUND. WATCHING UNTIL THE NEXT ROUND'); });
    n.on('hp', (m) => {
      if (m.hp < health.hp) { hud.damageFlash(clamp(0.35 + (health.hp - m.hp) / 60, 0.35, 1)); flinchRoll = (Math.random() - 0.5) * 0.12; flinchPitch = 0.03; sfx.hurt(); }
      if (m.ev) hud.toast('ARMOR BLOCKED', 700);
      if (!m.heal && m.from && m.from !== n.id) { const by = remote.map.get(m.from)?.d.group.position; if (by) feedback.hurtFrom([by.x, by.y, by.z]); }
      health.hp = m.hp;
      if (m.hp <= 0 && health.alive) { health.alive = false; die(t()); }
    });
    n.on('hit', (m) => { hud.hitMarker(m.head, m.killed); fx.damageNumber(m.point, m.damage, { head: m.head, killed: m.killed }); sfx.hit(m.head, m.killed); });
    n.on('shot', (m) => {
      const o = new THREE.Vector3(...m.o); o.y -= 0.15;
      let melee = false; try { melee = !!getWeapon(m.w).melee; } catch { /* */ }
      if (!melee) for (const e of m.ends) { const end = new THREE.Vector3(...e); fx.tracer(o, end, m.ends.length > 1 ? { width: 0.008, len: 4 } : {}); }
      try { const wd = getWeapon(m.w); if (wd.melee) sfx.slash(); else sfx.shoot(wd.sound); } catch { /* unknown weapon */ }
    });
    n.on('pickups', (m) => pickupVis.sync(m.list || []));
    n.on('armor', (m) => hud.setArmor(m.n));
    n.on('pk', (m) => {
      sfx.pickup();
      if (m.type === 'armor') { hud.setArmor(m.armor); hud.toast(`+ARMOR  (${m.armor}/5)`); }
      else if (m.type === 'util') { weapons.setWeapon(m.slot, m.id, t()); hud.toast(`+${m.name.toUpperCase()}  (PRESS ${m.slot})`, 2000); }
      else if (m.type === 'grenade') { const ws = weapons.slots[m.slot]; if (ws) ws.mag = Math.min(ws.def.mag, ws.mag + 1); hud.toast(`+${(m.name || 'GRENADE').toUpperCase()}`); }
      else { const ws = weapons.slots[m.slot]; if (ws) ws.reserve = Math.min(ws.def.reserve, ws.reserve + m.amount); hud.toast(`+${m.amount} AMMO`); }
    });
    n.on('correct', (m) => { player.pos[0] = m.x; player.pos[1] = m.y; player.pos[2] = m.z; player.vel[0] = player.vel[1] = player.vel[2] = 0; });
    n.on('profile', (m) => { Object.assign(profile.stats, m.stats); saveProfile(profile); });
    n.on('nuke', (m) => {
      const f = $('nuke'); if (f) { f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
      sfx.boom('frag', 1); hud.toast(`${m.name} HAS USED THE NUKE`, 3500);
    });
    if (isDev()) hud.toast('DEVELOPER: V = FLY, N = NUKE, INFINITE AMMO, CANNOT DIE', 5000);
    n.on('unlock', (m) => {
      if (m.ach) { profile.ach[m.ach] = Date.now(); hud.toast(`ACHIEVEMENT: ${ACHIEVEMENTS[m.ach]?.name || m.ach}`, 4000); }
      for (const id of m.skins || []) hud.toast(`SKIN UNLOCKED: ${getSkin(id).name.toUpperCase()} (SKINS & TAGS IN THE LOBBY MENU)`, 5000);
      saveProfile(profile);
    });
    n.on('rating', (m) => { profile.rating = m.rating; profile.games = m.games; profile.peak = Math.max(profile.peak || 0, m.rating); saveProfile(profile); ratingNote = `RATING ${m.rating} (${m.delta >= 0 ? '+' : ''}${m.delta})  -  PLACE ${m.place}/${m.of}  -  ${m.rounds ?? 0} ${seriesLabel()} WON`; });
    n.on('summary', (m) => { summary = m; });
    n.on('weapon', (m) => { weapons.setWeapon(1, m.id, t(), ggWeapon(m.id)); weapons.setWeapon(2, null, t()); if (weapons.slot !== 1) weapons.switchTo(1, t()); });
    n.on('ev', (m) => {
      const e = m.e;
      if (e.type === 'elimination') {
        dmHud.feed(e, n.id);
        if (e.victimId === n.id) spec.start(e.killerId, n.id, othersKnown(), othersAlive());   // I died: watch my killer
        else if (dead) spec.onElimination(e, n.id, othersKnown(), othersAlive());              // my killer (or whoever I'm watching) died: watch their killer
      }
      else if (e.type === 'roundStart' || e.type === 'start') sfx.respawn();
      else if (e.type === 'seriesEnd') seriesWinner = e.winnerName;
      else if (e.type === 'seriesOver') {
        const id = netMode, party = onlineState?.party, board = summary && { ...summary, winner: seriesWinner, rating: ratingNote, myId: n.id };
        netNotice = `MATCH OVER - ${seriesWinner ?? 'SOMEONE'} WON` + (ratingNote ? '  |  ' + ratingNote : ''); ratingNote = ''; summary = null; enterLobby(); netNoticeUntil = last + 5;
        if (board) {
          document.exitPointerLock?.();
          showScoreboard({ ...board, onClose: () => input.requestLock(), onAgain: () => { sfx.init(); input.requestLock(); pendingParty = party || null; enterMatch(id, last); } });
        }
      }
      // (kills / wins / XP are recorded by the server, which sends a 'profile' message with the new totals)
    });
    n.on('boom', (m) => { gren.boom(m); sfx.boom(m.kind, 1 - Math.hypot(m.pos[0] - player.pos[0], m.pos[2] - player.pos[2]) / 45); });
    n.on('impulse', (m) => player.addImpulse(m.v));
    n.on('pull', (m) => player.startPull(m.g, m.max, m.speed));
    n.on('push', (m) => player.startShove(m.g, m.dist, m.speed));
    n.on('flash', (m) => hud.blind(m.s));
    n.on('votes', (m) => { vote.counts = m.counts; });
    n.on('map', (m) => { if (onlineState) onlineState.voting = 0; vote.finish(MAP_NAMES[m.map]); arena.setMap(m.map, m.scale || 1); if (m.counts) hud.toast(`MAP: ${MAP_NAMES[m.map]}`, 3000); });
    for (const why of ['kicked', 'replaced']) n.on(why, () => { if (net !== n) return; netNotice = why === 'kicked' ? 'REMOVED FOR BEING INACTIVE' : 'YOU JOINED AGAIN ELSEWHERE'; netNoticeUntil = last + 6; enterLobby(); });
    n.on('teams', (m) => { teamHud.info = m; });
    n.on('protect', (m) => teamHud.protect(m.s));
    n.on('snap', (m) => { gren.syncProjectiles(m.gr || []); onlineState = m.state; dmFrozen = m.state.phase === 'countdown'; remote.sync(m.players, n.id); });
    n.on('close', () => {
      if (mode !== 'match' || net !== n) return;
      netNotice = 'DISCONNECTED FROM SERVER'; netNoticeUntil = last + 4;
      enterLobby();
    });
  }

  function enterMatch(id, now) {
    dmHud.modeName = id === 'teams' ? 'TEAM BATTLE' : 'DEATHMATCH';
    arena.setMap(0);
    dmHud.streaks.reset();
    stopLobbyNet(); stopOnline();
    mode = 'match'; nearSpot = null;
    loadoutOpen = false; document.body.classList.remove('loadout-open');
    gfx.scene = matchScene; matchScene.add(gfx.camera);
    player.world = arena.world;
    dead = false; deathT = 0; healLeft = 0; health.reset(); hud.setDead(false);
    spawnPlayer();
    weapons.infiniteReserve = id === 'sandbox';
    weapons.setLoadout(profile.loadout, now);
    weapons.recoil.reset();
    dummies.forEach((d) => d.reset());
    dm = null; gg = null; dmFrozen = false; dmKills = 0; dmHud.show(false);
    document.body.classList.toggle('in-sandbox', id === 'sandbox'); weapons.infiniteReserve = id === 'sandbox';
    sandboxReset(); setDummiesMove(true);
    dmBots.forEach((b) => { b.group.visible = false; b.respawnDelay = Infinity; });
    if (id === 'deathmatch') {
      dummies.forEach((d) => { d.group.visible = false; });        // the range dummies are for the practice modes
      dmHud.show(true);
      startOnline(now);
    } else if (id === 'teams') {
      dummies.forEach((d) => { d.group.visible = false; });
      dmHud.show(true);
      startOnline(now, 'teams');
    } else if (id === 'gungame') {
      dummies.forEach((d) => { d.group.visible = false; });
      dmHud.show(true);
      startOnline(now, 'gungame');
    } else { dummies.forEach((d) => { d.group.visible = true; }); weapons.targets = dummies; }
    document.body.classList.remove('in-lobby'); document.body.classList.add('in-match');
    $('mode-label').textContent = `${MODES[id].name}  -  ${MODES[id].note}`;
    setPrompt('');
  }

  function lobbyFrame(now, dt) {
    if (input.locked && !loadoutOpen) {
      const m = input.consumeMouse();
      player.rotate(-m.dx * input.sensitivity, -m.dy * input.sensitivity * (settings.invertY ? -1 : 1));
      input.consumeWheel();
      if (input.pressedThisFrame.has('KeyP')) { showParty(); }   // P: private party
      if (input.pressedThisFrame.has('KeyK')) { document.exitPointerLock?.(); settingsUI.open(); }   // K: settings
      const cmd = {
        forward: (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0),
        right: (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0),
        jump: input.isDown('Space'), dash: input.pressedThisFrame.has('KeyE'),
        crouch: input.isDown('ControlLeft'),
        speedMult: 1,
      };
      let remaining = dt;
      while (remaining > 1e-6) { const step = Math.min(remaining, MAX_STEP); player.update(step, cmd); remaining -= step; }

      // walking into a portal's glowing sheet starts that mode
      const gate = lobby.portals.find((q) => Math.abs(player.pos[0] - q.x) < q.halfW && Math.abs(player.pos[2] - q.z) < 0.4);
      if (gate) { enterMatch(gate.id, now); input.endFrame(); return; }
      const st = lobby.stations.loadout;
      nearSpot = Math.hypot(player.pos[0] - st.x, player.pos[2] - st.z) <= st.r ? { ...st, kind: 'station' } : null;
      if (nearSpot?.kind === 'station') setPrompt('[F]  OPEN LOADOUT');
      else setPrompt(now < netNoticeUntil ? netNotice : '');
      if (input.wasPressed('KeyF') && nearSpot?.kind === 'station') { openLoadout(); input.endFrame(); return; }
    } else {
      input.consumeMouse(); input.consumeWheel();
      if (loadoutOpen) {   // ease the camera toward the pedestal while the screen is open
        let d = loadoutTargetYaw - player.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        const k = Math.min(1, dt * 5);
        player.yaw += d * k; player.pitch += (0.05 - player.pitch) * k;
      }
    }

    if (lobbyNet && (lobbySendT -= dt) <= 0) { lobbySendT = 0.1; lobbyNet.send({ t: 'in', x: +player.pos[0].toFixed(2), y: +player.pos[1].toFixed(2), z: +player.pos[2].toFixed(2), yaw: +player.yaw.toFixed(3), cr: player.crouching }); }
    lobbyRemote.update(dt, now);
    player.applyToCamera(gfx.camera, { pitch: 0, yaw: 0, roll: 0, y: 0 });
    lobby.update(now, dt);
    gfx.render();
    input.endFrame();
  }
  $('to-lobby').addEventListener('click', () => { sfx.init(); enterLobby(); input.requestLock(); });

  function damagePlayer(amount, now) {
    const res = health.takeDamage(amount, now);
    if (res.dealt <= 0) return;
    hud.damageFlash(clamp(0.35 + amount / 60, 0.35, 1));
    flinchRoll = (Math.random() - 0.5) * 0.12; flinchPitch = 0.03;
    sfx.hurt();
    if (res.killed) die(now);
  }

  function die(now) {
    dead = true; deathAt = now; deathT = 0; healLeft = 0; hud.blindT = 0;
    sfx.death();
    if (net) { netMode === 'gungame' || onlineState?.phase === 'waiting' ? hud.setDead(true, RESPAWN_SECONDS) : hud.setDead(true, 0, 'LEFT / RIGHT CLICK OR THE ARROW KEYS SWITCH PLAYER'); }
    else if (gg) { profile.stats.deaths++; saveProfile(profile); gg.recordKill(null, ME_ID); hud.setDead(true, RESPAWN_SECONDS); }
    else if (dm) { profile.stats.deaths++; saveProfile(profile); dm.recordKill(null, ME_ID); hud.setDead(true, 0, 'Spectating until the round ends'); }
    else hud.setDead(true, RESPAWN_SECONDS);
  }

  function respawn(now) {
    dead = false; deathT = 0; healLeft = 0;
    if (gg) { const s = arena.dmSpawns[Math.floor(Math.random() * arena.dmSpawns.length)]; player.spawn(s.x, s.y, s.z, s.yaw); weapons.setWeapon(1, gg.weaponFor(ME_ID), now); }
    else spawnPlayer();
    health.reset();
    weapons.refillAll();
    weapons.recoil.reset();
    weapons.current?.equip(now);
    vm.equip(weapons.current?.def.equipTime ?? 0.4);
    hud.setDead(false);
    sfx.respawn();
  }

  // ---------------------------------------------------------------- menu / pointer lock
  input.onLockChange = (locked) => document.body.classList.toggle('playing', locked);
  $('play').addEventListener('click', () => { sfx.init(); input.requestLock(); });
  const settingsUI = new SettingsUI($('settings'), settings, applySettings);
  applySettings(settings);
  $('open-settings').addEventListener('click', (e) => { e.stopPropagation(); settingsUI.open(); });
  $('fullscreen').addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
  document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? 'EXIT FULLSCREEN (F11)' : 'FULLSCREEN (F11)'; });
  $('overlay').addEventListener('click', (e) => { if (e.target.id === 'overlay' && !settingsUI.isOpen()) { sfx.init(); input.requestLock(); } });

  // ---------------------------------------------------------------- dev tools (until the M3 loadout UI)
  function cycleWeapon(slot, list, now) {
    const cur = weapons.slots[slot]?.def.id;
    const i = list.findIndex((w) => w.id === cur);
    const next = list[(i + 1) % list.length];
    weapons.setWeapon(slot, next.id, now);
    if (weapons.slot !== slot) weapons.switchTo(slot, now);
  }

  let fpsAcc = 0, fpsFrames = 0, hudTimer = 0;
  let last = performance.now() / 1000;
  const aimDir = new THREE.Vector3();

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const now = nowMs / 1000;
    const dt = clamp(now - last, 0, MAX_FRAME);
    last = now;
    if (mode === 'lobby') { lobbyFrame(now, dt); return; }

    const ws = weapons.current;
    const def = ws?.def;
    let lookDX = 0, lookDY = 0;

    if (input.locked) {
      // ---- look (recoil is cancelled by pulling against it) ----
      const m = input.consumeMouse();
      lookDX = m.dx; lookDY = m.dy;
      if (!dead) {
        const sens = input.sensitivity * (def ? lerp(1, def.ads.sens * settings.adsSens, weapons.adsT) : 1);
        const rem = weapons.recoil.compensate(-m.dy * sens * (settings.invertY ? -1 : 1), -m.dx * sens);
        player.rotate(rem.dYaw, rem.dPitch);
      }

      // ---- spectating: the < NAME > bar at the bottom; with the mouse captured, left click / right arrow = next player, right click / left arrow = previous ----
      if (dead && net) {
        const l = input.mouseButtons.has(0), r = input.mouseButtons.has(2);
        const next = (l && !specLmb) || input.wasPressed('ArrowRight'), prev = (r && !specRmb) || input.wasPressed('ArrowLeft');
        specLmb = l; specRmb = r;
        if (next !== prev) { spec.cycle(next ? 1 : -1, net.id, othersAlive()); specShown = null; }
      } else { specLmb = input.mouseButtons.has(0); specRmb = input.mouseButtons.has(2); }

      // ---- developer powers (the server only honours them for the developer account) ----
      if (isDev() && net && !dead) {
        if (input.wasPressed('KeyV')) { player.flying = !player.flying; hud.toast(player.flying ? 'FLIGHT ON  (V TO LAND, SPACE UP, CTRL DOWN)' : 'FLIGHT OFF', 1800); }
        if (input.wasPressed('KeyN')) net.send({ t: 'nuke' });
        const ws = weapons.current; if (ws && ws.def && Number.isFinite(ws.def.mag)) { ws.mag = ws.def.mag; if (Number.isFinite(ws.def.reserve)) ws.reserve = ws.def.reserve; }   // unlimited ammo
      } else if (player.flying && !isDev()) player.flying = false;

      // ---- dev keys ----
      if (!dm && !gg && !net) {
        if (input.wasPressed('KeyP')) cycleWeapon(1, PRIMARIES, now);
        if (input.wasPressed('KeyO')) cycleWeapon(2, SECONDARIES, now);
        if (input.wasPressed('KeyH') && !dead) damagePlayer(25, now);
        if (input.wasPressed('KeyB')) weapons.refillAll();
        if (input.wasPressed('KeyT')) dummies.forEach((d) => d.reset());
        if (input.wasPressed('KeyY')) sandboxReset();
        if (input.wasPressed('KeyG')) setDummiesMove(!dummiesMove);
      }

      // ---- movement ----
      const trigger = input.mouseDown(0) && !dmFrozen && !(net && onlineState?.phase !== 'live' && onlineState?.phase !== 'waiting');
      const adsHeld = input.isDown('ShiftLeft') || input.isDown('ShiftRight');   // hold Shift to aim down sights
      const idle = dead || dmFrozen;
      const cmd = {
        forward: idle ? 0 : (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0),
        right: idle ? 0 : (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0),
        jump: !idle && input.isDown('Space'),
        dash: !idle && input.wasPressed('KeyE'),   // E: dash
        crouch: !idle && (input.isDown('ControlLeft')),
        speedMult: def ? def.moveMult * lerp(1, def.ads.speedMult, weapons.adsT) : 1,
      };
      let remaining = dt;
      while (remaining > 1e-6) {
        const step = Math.min(remaining, MAX_STEP);
        player.update(step, cmd);
        if (player.dashed) { netDash = true; sfx.dash?.(); }
        remaining -= step;
      }

      // ---- view offsets: recoil is applied by the weapon system, flinch/death here ----
      flinchRoll *= Math.exp(-dt * 9); flinchPitch *= Math.exp(-dt * 7);
      if (dead) {
        deathT = Math.min(1, deathT + dt / 0.9);
        const e = ease(deathT);
        view.y = -(player.eye - 0.3) * e; view.roll = 1.15 * e; view.pitch = -0.25 * e;
        if (net && netMode === 'gungame') hud.setDead(true, Math.max(0, RESPAWN_SECONDS - (now - deathAt)));
        else if (dm || net) { /* spectate: the round flow brings you back */ }
        else if (now - deathAt >= RESPAWN_SECONDS) respawn(now);
        else hud.setDead(true, RESPAWN_SECONDS - (now - deathAt));
      } else {
        view.y = 0; view.roll = flinchRoll; view.pitch = flinchPitch;
      }
      const cameraOffsets = () => ({
        pitch: view.pitch + weapons.recoil.pitch, yaw: weapons.recoil.yaw, roll: view.roll, y: view.y,
      });

      // ---- combat (aim = camera as it is right now, including recoil) ----
      player.applyToCamera(gfx.camera, cameraOffsets()); spectateCam();
      gfx.camera.updateMatrixWorld(true);
      gfx.camera.getWorldDirection(aimDir);
      const aim = { origin: [gfx.camera.position.x, gfx.camera.position.y, gfx.camera.position.z], dir: [aimDir.x, aimDir.y, aimDir.z] };
      const intent = {
        trigger, ads: adsHeld,
        reload: input.wasPressed('KeyR'),
        slot: input.wasPressed('Digit1') ? 1 : input.wasPressed('Digit2') ? 2 : input.wasPressed('Digit3') ? 3 : input.wasPressed('Digit4') ? 4 : 0,
        swap: input.wasPressed('KeyQ'),
        wheel: input.consumeWheel(),
      };
      const ps = {
        speedRatio: Math.min(1.6, player.speed / PLAYER.walkSpeed), onGround: !player.inAir,
        crouching: player.crouching, sprinting: false, dead, hurt: health.hp < health.max,
      };
      weapons.update(dt, now, intent, aim, ps);
      feedback.update(dt, player, mode === 'match' ? weapons.targets : []);
      if (net) {
        if (intent.reload) netReload = true;
        netDir[0] = aim.dir[0]; netDir[1] = aim.dir[1]; netDir[2] = aim.dir[2];
        netTimer += dt;
        if (netTimer >= (trigger ? 1 / 90 : 1 / 30)) {
          netTimer = 0;
          net.send({ t: 'in', x: +player.pos[0].toFixed(3), y: +player.pos[1].toFixed(3), z: +player.pos[2].toFixed(3), yaw: +player.yaw.toFixed(4), pitch: +player.pitch.toFixed(4),
            cr: player.crouching ? 1 : 0, ey: +(gfx.camera.position.y - player.pos[1]).toFixed(3), air: player.inAir ? 1 : 0, dash: netDash ? 1 : 0, fly: player.flying ? 1 : 0, dir: netDir.map((v) => +v.toFixed(4)), trig: trigger && !dead, ads: adsHeld, reload: netReload, slot: weapons.slot });
          netReload = false; netDash = false;
        }
      }
      { const tb = $('throwbar'); const on = weapons.charging && !dead; if (tb) { tb.classList.toggle('on', !!on); if (on) tb.firstElementChild.style.width = Math.round(weapons.charge * 100) + '%'; } }
      player.applyToCamera(gfx.camera, cameraOffsets()); spectateCam();   // include the kick from this frame's shots
    } else {
      input.consumeMouse(); input.consumeWheel();
      player.applyToCamera(gfx.camera, { pitch: weapons.recoil.pitch, yaw: weapons.recoil.yaw, roll: view.roll, y: view.y });
    }

    // ---- FOV (aim down sights zooms the world, not the weapon) ----
    const adsT = weapons.adsT;
    const targetFov = def ? lerp(BASE_FOV, def.ads.fov, ease(adsT)) : BASE_FOV;
    if (Math.abs(gfx.camera.fov - targetFov) > 0.01) { gfx.camera.fov = targetFov; gfx.camera.updateProjectionMatrix(); }

    if (!dm && !gg && !net && mode === 'match') sandboxPanel(now);

    // ---- grenades and the grappling hook rope ----
    if (mode === 'match' && !net) { grenadeSim.update(dt, now); gren.syncProjectiles(grenadeSim.list()); }
    gren.update(dt);
    if (player.grapple && player.grapple.anchor) { const hand = new THREE.Vector3(0.22, -0.22, -0.45); gfx.camera.localToWorld(hand); gren.setRope([hand.x, hand.y, hand.z], player.grapple.anchor); } else gren.setRope(null, null);

    // ---- online deathmatch ----
    if (net) {
      remote.update(dt, now); pickupVis.update(dt);
      const voting = onlineState?.voting || 0;
      if (onlineState?.votes) vote.counts = onlineState.votes;
      teamHud.update(net.id, remote.map);
      vote.render(voting, MAP_NAMES, (map) => net?.send({ t: 'vote', map }));
      if (onlineState) { netMode === 'gungame' ? dmHud.setGunGame(onlineState, net.id, GG_NAMES) : dmHud.setState(onlineState, net.id); dmHud.showBoard(input.isDown('Tab')); }
    }

    // ---- gun game flow ----
    if (gg) {
      ggEvents(gg.update(dt), now);
      profile.stats.playtime += dt;
      if (gg) dmHud.setGunGame(gg.getState(ME_ID), ME_ID, GG_NAMES);
      dmHud.showBoard(input.isDown('Tab'));
    }

    if (pendingLobby) { const msg = pendingLobby; pendingLobby = null; netNotice = msg; enterLobby(); netNoticeUntil = last + 5; gfx.render(); input.endFrame(); return; }

    // ---- deathmatch round flow ----
    if (dm) {
      dmEvents(dm.update(dt), now);
      profile.stats.playtime += dt;
      if (dm) dmHud.setState(dm.getState(), ME_ID);
      dmHud.showBoard(input.isDown('Tab'));
    }

    // ---- Med Kit healing over time (offline modes) ----
    if (healLeft > 0) {
      if (dead || !health.alive) healLeft = 0;
      else { const h = Math.min(healLeft, healRate * dt, health.max - health.hp); health.heal(h); healLeft -= h; if (health.hp >= health.max) healLeft = 0; }
    }

    // ---- world + effects ----
    for (const d of dummies) d.update(dt, now);
    for (const b of dmBots) b.update(dt, now);
    fx.update(dt, gfx.camera);
    const ws2 = weapons.current;
    vm.update(dt, {
      adsT, speedRatio: player.speed / PLAYER.walkSpeed, onGround: !player.inAir, sprinting: false,
      reloadProgress: ws2 ? ws2.reloadProgress(now) : -1, reloadType: ws2?.def.reload.type,
      lookDX: lookDX * (1 / 60) / Math.max(dt, 1 / 240), lookDY: lookDY * (1 / 60) / Math.max(dt, 1 / 240),
      hidden: dead,
    });

    // ---- HUD ----
    const spread = weapons.spreadDeg({ speedRatio: Math.min(1.6, player.speed / PLAYER.walkSpeed), onGround: !player.inAir, crouching: player.crouching });
    const gap = 4 + Math.tan(spread * Math.PI / 180) / Math.tan((gfx.camera.fov * Math.PI / 180) / 2) * (window.innerHeight / 2);
    hud.setCrosshair(clamp(gap, 4, 220));
    hud.setScoped(!!def?.ads.scope && adsT > 0.85);
    hud.setHealth(health.hp, health.max);
    hud.setWeapon(weapons.getHudState(now));
    hud.updateVignette(dt, health.ratio, health.alive);

    arena.sky?.update(gfx.camera.position, now);
    gfx.render(vm.scene, vm.camera);
    input.endFrame();

    fpsAcc += dt; fpsFrames++; hudTimer += dt;
    if (hudTimer >= 0.25) {
      const st = weapons.stats;
      hud.setDebug({
        fps: String(Math.round(fpsFrames / Math.max(fpsAcc, 1e-6))),
        pos: player.pos.map((v) => v.toFixed(1)).join(', '),
        speed: player.speed.toFixed(1) + ' m/s',
        state: (player.inAir ? 'air' : 'ground') + (player.crouching ? ' crouch' : '') + (player.dashT > 0 ? ' dash' : ''),
        spread: spread.toFixed(2) + '°',
        acc: `${st.shotsHit}/${st.shotsFired}` + (st.shotsFired ? ` (${Math.round(100 * st.shotsHit / st.shotsFired)}%)` : ''),
      });
      fpsAcc = 0; fpsFrames = 0; hudTimer = 0;
    }
  }
  enterLobby();
  requestAnimationFrame(frame);

  // Test hook for automated checks.
  window.__arena = { pickupVis, player, world: arena.world, input, weapons, dummies, health, hud, fx, vm, me, dmBots, getDm: () => dm, getGg: () => gg, syncProfile, isServerProfile: () => serverProfile, getNet: () => net, remote, sbStats, isFrozen: () => dmFrozen, enterMatch: (id) => enterMatch(id, performance.now() / 1000), enterLobby, getMode: () => mode, lobby, profile, loadoutUI, isLoadoutOpen: () => loadoutOpen, damagePlayer: (n) => damagePlayer(n, last) };
} catch (e) {
  console.error(e);
  $('error').textContent = 'Failed to start: ' + e.message + ' (Three.js is loaded from a CDN - check your internet connection.)';
}
