// SHADOWSTRIKE client bootstrap + game loop (M2: combat).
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
import { loadProfile, saveProfile } from './profile/Profile.js';
import { LoadoutUI } from './ui/LoadoutUI.js';
import { PRIMARIES, SECONDARIES, DEFAULT_LOADOUT } from '../../shared/weapons.js';
import { Deathmatch, assignSpawns } from '../../shared/modes/Deathmatch.js';
import { GunGame, GG_LADDER } from '../../shared/modes/GunGame.js';
import { getWeapon, ggWeapon } from '../../shared/weapons.js';
import { SandboxStats } from '../../shared/sandboxStats.js';
import { Bot, NavGrid, skillFor } from './ai/Bot.js';
import { Pickups, findPickupSpots, evadeChance, PICKUPS, GG_PICKUPS, DROP_UTILITIES } from '../../shared/pickups.js';
import { rateMatch, placesFromStandings } from '../../shared/rating.js';
import { PickupVisuals } from './world/PickupVisuals.js';
import { playerHitboxes } from '../../shared/combat.js';
import { showScoreboard } from './ui/Scoreboard.js';
import { setupGuide } from './ui/Guide.js';
import { Feedback } from './ui/Feedback.js';
import { DmHud } from './ui/DmHud.js';
import { GrenadeFx } from './combat/GrenadeFx.js';
import { grappleHit } from '../../shared/combat.js';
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
      addDamage(ME_ID, damage);
      hud.hitMarker(head, killed);
      if (killed && (dm || gg))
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
      return [{ id: 'me', pos: player.pos, alive: health.alive && !dead, dir: [tmpDir.x, tmpDir.y, tmpDir.z] },
        ...weapons.targets.map((t, i) => ({ id: t.id || 't' + i, pos: [t.group.position.x, t.group.position.y, t.group.position.z], alive: !!t.alive && t.group.visible !== false,
          dir: t.body ? [-Math.sin(t.body.yaw), 0, -Math.cos(t.body.yaw)] : undefined }))];
    },
    hooks: {
      damage: (id, amount, ownerId, kind) => {
        if (last < safeUntil) return;
        const owner = dmBots.find((b) => b.id === ownerId);
        if (owner) amount *= owner.skill.dmg;
        if (id === 'me') { damagePlayer(amount, last, owner); return; }
        const t = targetById(id); if (!t) return;
        const res = t.takeDamage(amount, { source: owner || me, weapon: kind, now: last });
        if (owner && owner !== t) addDamage(owner.id, res.dealt);
        if (owner) { if (res.killed && owner !== t) (dm || gg)?.recordKill(owner.id, t.id, { weapon: owner.def.name }); else if (res.killed) (dm || gg)?.recordKill(null, t.id); }
        else hooks.onHit({ target: t, point: [t.group.position.x, t.group.position.y + 1, t.group.position.z], damage: res.dealt ?? amount, head: false, killed: !!res.killed });
      },
      impulse: (id, v) => { (id === 'me' ? player : targetById(id)?.body)?.addImpulse(v); },
      pull: (id, g, max, speed) => { (id === 'me' ? player : targetById(id)?.body)?.startPull(g, max, speed); },
      push: (id, g, dist, speed) => { (id === 'me' ? player : targetById(id)?.body)?.startShove(g, dist, speed); },
      flash: (id, sec) => { if (id === 'me') hud.blind(sec); else { const t = targetById(id); if (t) t.blind = sec; } },
      boom: (b) => { gren.boom(b); sfx.boom(b.kind, 1 - Math.hypot(b.pos[0] - player.pos[0], b.pos[2] - player.pos[2]) / 45); },
    },
  });
  const targetById = (id) => weapons.targets.find((t, i) => (t.id || 't' + i) === id);
  let healLeft = 0, healRate = 0;      // Med Kit (offline modes): HP still to restore, per second
  const weapons = new WeaponManager({ world: arena.world, targets: dummies, owner: me, hooks });
  weapons.setLoadout(DEFAULT_LOADOUT, performance.now() / 1000);

  // ---------------------------------------------------------------- player state
  let dead = false, deathAt = 0, deathT = 0, netDash = false;
  /** Deathmatch: a dead player watches a surviving bot until the next round. */
  function spectateCam() {
    const b = dead && dm ? dmBots.find((x) => x.alive) : null; if (!b) return;
    const p = b.pos, yaw = b.body.yaw, head = [p[0], p[1] + 1.6, p[2]], back = [Math.sin(yaw), 0.25, Math.cos(yaw)];
    const hit = arena.world.raycast(head, back, 3.4), dist = hit ? Math.max(0.6, hit.dist - 0.3) : 3.4;
    gfx.camera.position.set(head[0] + back[0] * dist, head[1] + back[1] * dist, head[2] + back[2] * dist);
    gfx.camera.lookAt(head[0], head[1], head[2]);
    $('spec-name').textContent = b.name;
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
    deathmatch: { name: 'DEATHMATCH', note: 'you against AI bots' },
    gungame: { name: 'GUN GAME', note: 'you against AI bots' },
    sandbox: { name: 'SANDBOX', note: 'infinite ammo, free weapon swaps, live damage stats' },
  };
  let mode = 'lobby', nearSpot = null;

  // ---- Deathmatch (M4) ----
  const dmHud = new DmHud();
  dmHud.streaks.onAnnounce = (level) => sfx.streak(level);
  setupGuide();
  const navs = [];
  let nav = (navs[0] = new NavGrid(arena.world, arena.half)), mapTurn = 0;
  const dmBots = [1, 2, 3, 4, 5].map((n) => new Bot(matchScene, 'bot' + n, 'AI ' + n));
  let matchSkill = skillFor(1000), matchRating = null, armor = 0;
  const pickupVis = new PickupVisuals(matchScene);
  let pickups = new Pickups({ spots: findPickupSpots(arena.world, arena.dmSpawns, { edge: arena.half - 3 }) });
  let pickupClock = 0;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const playerTarget = { id: 'me', get alive() { return !dead && health.alive; }, get pos() { return player.pos; }, get crouching() { return player.crouching; },
    getHitboxes: () => playerHitboxes(player.pos[0], player.pos[1], player.pos[2], player.crouching, player.yaw) };
  const botCtx = {
    world: arena.world, nav, active: false, zones: () => grenadeSim.zones,
    onThrow: (bot, kind, origin, dir, power) => { grenadeSim.throw(bot.id, kind, origin, dir, power); },
    onBounce: (bot, def, origin, dir) => { grenadeSim.shoot(bot.id, origin, dir, { ...def.bounce, damage: def.damage, headMult: def.headMult }); },
    grapple: (bot, origin, dir, range) => grappleHit(arena.world, [], [], origin, dir, range, bot), enemies: [playerTarget, ...dmBots],
    onShot: (bot, def, eye, ends) => {
      const near = 1 - Math.hypot(eye[0] - player.pos[0], eye[2] - player.pos[2]) / 45;
      if (def.melee) { if (near > 0.8) sfx.slash(); return; }
      const o = new THREE.Vector3(eye[0], eye[1] - 0.15, eye[2]);
      for (const e of ends) fx.tracer(o, new THREE.Vector3(...e), ends.length > 1 ? { width: 0.008, len: 4 } : {});
      if (near > 0.15) sfx.shoot(def.sound);
    },
    onDamage: (bot, target, amount) => {
      if (last < safeUntil) return;
      const worn = target === playerTarget ? armor : target.armor;
      if (Math.random() < evadeChance(worn)) amount /= 2;
      if (target === playerTarget) { damagePlayer(amount, last, bot); return; }
      const res = target.takeDamage(amount, { source: bot, now: last });
      addDamage(bot.id, res.dealt);
      if (res.killed) (dm || gg)?.recordKill(bot.id, target.id, { weapon: bot.def.name });
    },
  };
  const botsIn = () => (dm || gg)?.players;
  function armBot(b) {
    if (gg) { b.arm(ggWeapon(gg.weaponFor(b.id))); return; }   // gun game: ladder weapon only, like you
    const main = pick(PRIMARIES.filter((w) => !w.grapple));
    const gear = [pick(['knife', 'med_kit', 'shockwave_grenade', 'vortex_grenade', 'grappling_hook']), pick(['frag_grenade', 'smoke_grenade', 'flash_grenade', 'incendiary_grenade'])];
    b.arm(getWeapon(Math.random() < 0.15 ? 'ricochet' : main.id), gear.map(getWeapon));
  }
  const protect = (b) => { const hit = b.takeDamage.bind(b); if (!b.guarded) { b.guarded = true; b.takeDamage = (n, info) => (last < safeUntil ? { dealt: 0, killed: false, hp: b.health.hp } : hit(n, info)); } };
  function spawnBot(b, s) { protect(b); b.skill = matchSkill; b.armor = 0; armBot(b); b.spawnAt(s, arena.world); }

  function resetItems() { grenadeSim.clear(); gren.clear(); pickups.reset(pickupClock); pickupVis.clear(); pickupVis.sync(pickups.list()); armor = 0; hud.setArmor(0); }
  const thrownSlot = () => [4, 3].map((n) => weapons.slots[n]).find((w) => w?.def.grenade && w.mag < w.def.mag);
  const lowSlot = () => [1, 2].map((n) => weapons.slots[n]).find((w) => w && Number.isFinite(w.def.reserve) && w.reserve < w.def.reserve);
  function stepPickups(dt) {
    let changed = pickups.update(pickupClock += dt);
    if (!dead) {
      const it = pickups.near(player.pos, (c) => (c.type === 'armor' ? armor < PICKUPS.armor.max : DROP_UTILITIES[c.type] ? true : c.type === 'grenade' ? !!thrownSlot() : !!lowSlot()));
      if (it) {
        if (it.type === 'armor') { hud.setArmor(++armor); hud.toast(`+ARMOR  (${armor}/5)`); }
        else if (DROP_UTILITIES[it.type]) { const { slot, ids } = DROP_UTILITIES[it.type], id = pick(ids); weapons.setWeapon(slot, id, last); hud.toast(`+${getWeapon(id).name.toUpperCase()}  (PRESS ${slot})`, 2000); }
        else if (it.type === 'grenade') { thrownSlot().mag++; hud.toast('+GRENADE'); }
        else { const w = lowSlot(); w.reserve = Math.min(w.def.reserve, w.reserve + PICKUPS.ammo.amount); hud.toast('+AMMO'); }
        pickups.take(it.id, pickupClock); sfx.pickup(); changed = true;
      }
    }
    for (const b of dmBots) {   // bots grab armor and grenades too (their ammo is unlimited)
      if (!b.alive || !b.group.visible) continue;
      const spent = () => b.gear.find((g) => g.used && g.def.grenade);
      const it = pickups.near(b.pos, (c) => (c.type === 'armor' ? b.armor < PICKUPS.armor.max : (c.type === 'grenade' && !!spent()) || !!DROP_UTILITIES[c.type]));
      if (it) { if (it.type === 'armor') b.armor++; else if (DROP_UTILITIES[it.type]) { const d = DROP_UTILITIES[it.type]; b.gear = [...b.gear.filter((g) => !d.ids.includes(g.def.id)), { def: getWeapon(pick(d.ids)), used: false }]; } else spent().used = false; pickups.take(it.id, pickupClock); changed = true; }
    }
    if (changed) pickupVis.sync(pickups.list());
    pickupVis.update(dt);
  }

  // ---- rating: decides how good the bots are, and moves with your results ----
  const ratingLine = () => { $('rating-line').textContent = `YOUR RATING: ${profile.rating}  (bots match it)`; };
  function settleRating(forfeit = false) {
    if (matchRating === null) return '';
    const m = dm || gg, list = m.standings(), places = placesFromStandings(list);
    const res = rateMatch(list.map((p) => ({ id: p.id, place: forfeit ? (p.id === ME_ID ? list.length : 1) : places.get(p.id),
      rating: p.id === ME_ID ? profile.rating : matchRating, games: profile.games }))).get(ME_ID);
    matchRating = null; profile.rating = res.rating; profile.games++; profile.peak = Math.max(profile.peak || 0, res.rating);
    saveProfile(profile); ratingLine();
    return `RATING ${res.rating} (${res.delta >= 0 ? '+' : ''}${res.delta})`;
  }

  /** The spawn point farthest from everyone who is alive. */
  function safeSpawn() {
    const alive = botCtx.enemies.filter((e) => e.alive && (e === playerTarget || e.group.visible));
    const room = (s) => Math.min(99, ...alive.map((e) => Math.hypot(e.pos[0] - s.x, e.pos[2] - s.z))) + Math.random() * 6;
    return arena.dmSpawns.map((s) => [room(s), s]).sort((a, b) => b[0] - a[0])[0][1];
  }
  function healKiller(e) {
    if (!gg || e.type !== 'elimination' || !e.killerId) return;
    if (e.killerId === ME_ID) { if (!dead) health.heal(health.max); }
    else { const b = dmBots.find((x) => x.id === e.killerId); if (b?.alive) { b.health.heal(b.health.max); b._drawLabel(); } }
  }
  function updateBots(dt, now) {
    const phase = (dm || gg)?.phase ?? null;
    if (phase === 'live' && wasPhase === 'countdown') { safeUntil = last + 5; hud.toast('SPAWN PROTECTION: 5s', 5000); }
    wasPhase = phase;
    botCtx.active = !dmFrozen && (dm || gg)?.phase === 'live';
    botCtx.holdFire = last < safeUntil;   // move, but don't shoot, during spawn protection
    if (dm || gg) stepPickups(dt);
    for (const b of dmBots) {
      if (!botsIn()?.has(b.id)) continue;
      if (gg) {
        if (!b.alive && now - b.deadAt > 3) spawnBot(b, safeSpawn());
        else if (b.def && b.def.id !== gg.weaponFor(b.id)) armBot(b);
      }
      b.update(dt, now, botCtx);
    }
  }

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
    resetItems();
    dmBots.forEach((b) => spawnBot(b, spawns.get(b.id)));
  }

  // Gun Game: the weapon is dictated by your ladder level; slot 2 stays empty.
  function ggGiveWeapon(now) {
    const id = gg.weaponFor(ME_ID);
    weapons.setWeapon(1, id, now, ggWeapon(id)); weapons.setWeapon(2, null, now);
    if (weapons.slot !== 1) weapons.switchTo(1, now);
    weapons.refillAll();
  }
  function ggStartMatch(now) {
    const spawns = assignSpawns([ME_ID, ...dmBots.map((b) => b.id)], arena.dmSpawns);
    const sp = spawns.get(ME_ID);
    player.spawn(sp.x, sp.y, sp.z, sp.yaw);
    dead = false; deathT = 0; health.reset(); hud.setDead(false);
    weapons.setLoadout({ primary: gg.weaponFor(ME_ID), secondary: null }, now); weapons.recoil.reset();
    resetItems();
    dmBots.forEach((b) => spawnBot(b, spawns.get(b.id)));
  }
  function ggEvents(events, now) {
    for (const e of events) {
      healKiller(e);
      if (e.type === 'countdown') { ggStartMatch(now); dmFrozen = true; }
      else if (e.type === 'start') { dmFrozen = false; sfx.respawn(); }
      else if (e.type === 'seriesEnd') { seriesWinner = e.winnerName; ratingNote = settleRating(); summary = { winner: e.winnerName, rating: ratingNote, rows: e.standings.map((r) => ({ ...r, damage: dealt.get(r.id) || 0 })) }; }
      else if (e.type === 'seriesOver') pendingLobby = `MATCH OVER - ${seriesWinner ?? 'SOMEONE'} REACHED 3 WINS  |  ${ratingNote}`;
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
      else if (e.type === 'seriesEnd') { seriesWinner = e.winnerName; ratingNote = settleRating(); summary = { winner: e.winnerName, rating: ratingNote, rows: e.standings.map((r) => ({ ...r, damage: dealt.get(r.id) || 0 })) }; }
      else if (e.type === 'seriesOver') pendingLobby = `MATCH OVER - ${seriesWinner ?? 'SOMEONE'} WON GUN GAME  |  ${ratingNote}`;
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
    (lo) => { saveProfile(profile); lobby.setLoadout(lo); });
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

  function setPrompt(text) {
    const el = $('prompt');
    el.textContent = text || '';
    el.classList.toggle('on', !!text);
  }

  function enterLobby() {
    if (matchRating !== null) { netNotice = 'LEFT THE MATCH: COUNTS AS A LOSS  |  ' + settleRating(true); netNoticeUntil = last + 5; }
    armor = 0; pickupVis.clear();
    hud.blindT = 0; hud.setDead(false);   // leaving while dead or flashed must not follow you out
    mode = 'lobby'; nearSpot = null; hud.setArmor(0); dead = false; deathT = 0; gren.clear(); grenadeSim.clear(); player.cancelGrapple?.();
    dm = null; gg = null; dmFrozen = false; dmKills = 0; dmHud.show(false); dmBots.forEach((b) => { b.group.visible = false; }); dummies.forEach((d) => { d.group.visible = true; });
    loadoutOpen = false; document.body.classList.remove('loadout-open');
    gfx.scene = lobbyScene; lobbyScene.add(gfx.camera);
    player.world = lobby.world;
    player.spawn(lobby.spawn.x, lobby.spawn.y, lobby.spawn.z, lobby.spawn.yaw);
    gfx.camera.fov = BASE_FOV; gfx.camera.updateProjectionMatrix();
    lobby.setStats(profile.stats, profile.rating, profile.games); lobby.setLoadout(profile.loadout); lobby.setUsername(profile.username);
    document.body.classList.add('in-lobby'); document.body.classList.remove('in-match', 'dead', 'scoped', 'in-sandbox');
    setPrompt('');
  }

  let summary = null;
  let seriesWinner = null, ratingNote = '', netNotice = '', netNoticeUntil = 0;
  const net = null;   // singleplayer: there is no server

  const dealt = new Map();   // damage done by each fighter this match
  const addDamage = (id, n) => dealt.set(id, (dealt.get(id) || 0) + (n || 0));
  function showSummary(id) {
    if (!summary) return;
    const board = summary; summary = null;
    document.exitPointerLock?.();
    showScoreboard({ ...board, myId: ME_ID, onClose: () => input.requestLock(), onAgain: () => { sfx.init(); input.requestLock(); enterMatch(id, last); } });
  }
  let pickupDefs = PICKUPS, safeUntil = 0, wasPhase = null;   // spawn protection: 5 s after each start
  function useMap(n) {
    arena.setMap(n);
    botCtx.nav = nav = (navs[n] ||= new NavGrid(arena.world, arena.half));
    pickups = new Pickups({ spots: findPickupSpots(arena.world, arena.dmSpawns, { edge: arena.half - 3 }), defs: pickupDefs });
  }
  function startMatch(Mode, id, now) {
    pickupDefs = id === 'gungame' ? GG_PICKUPS : PICKUPS; safeUntil = 0; wasPhase = null;
    useMap(mapTurn++ % MAP_NAMES.length);   // the maps take turns
    dealt.clear(); summary = null;
    weapons.targets = dmBots;
    matchRating = profile.rating; matchSkill = skillFor(matchRating);
    const m = new Mode();
    m.addParticipant(ME_ID, profile.username);
    // add every bot before the first round starts
    m.cfg.minPlayers = dmBots.length + 1; m.cfg.maxPlayers = dmBots.length + 1;
    dmBots.forEach((b) => m.addParticipant(b.id, b.name));
    m.cfg.minPlayers = 2;
    if (id === 'gungame') { gg = m; ggEvents(gg.update(0), now); } else { dm = m; dmEvents(dm.update(0), now); }
    $('mode-label').textContent = `${MODES[id].name}  -  VS ${dmBots.length} BOTS (RATED ${matchRating})  -  ${MAP_NAMES[arena.mapId]}`;
  }

  function enterMatch(id, now) {
    arena.setMap(0);
    dmHud.streaks.reset();
    mode = 'match'; nearSpot = null; gren.clear(); grenadeSim.clear();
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
      startMatch(Deathmatch, id, now);
    } else if (id === 'gungame') {
      dummies.forEach((d) => { d.group.visible = false; });
      dmHud.show(true);
      startMatch(GunGame, id, now);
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

    player.applyToCamera(gfx.camera, { pitch: 0, yaw: 0, roll: 0, y: 0 });
    lobby.update(now, dt);
    gfx.render();
    input.endFrame();
  }
  $('to-lobby').addEventListener('click', () => { sfx.init(); enterLobby(); input.requestLock(); });

  function damagePlayer(amount, now, killer = null) {
    if (dead) return;
    if (killer) feedback.hurtFrom(killer.pos);
    const res = health.takeDamage(amount, now);
    if (res.dealt <= 0) return;
    hud.damageFlash(clamp(0.35 + amount / 60, 0.35, 1));
    flinchRoll = (Math.random() - 0.5) * 0.12; flinchPitch = 0.03;
    sfx.hurt();
    if (killer) addDamage(killer.id, res.dealt ?? amount);
    if (res.killed) die(now, killer);
  }

  function die(now, killer = null) {
    dead = true; deathAt = now; deathT = 0; healLeft = 0; hud.blindT = 0;
    sfx.death();
    if (gg) { profile.stats.deaths++; saveProfile(profile); gg.recordKill(killer?.id ?? null, ME_ID, { weapon: killer?.def.name }); hud.setDead(true, RESPAWN_SECONDS); }
    else if (dm) { profile.stats.deaths++; saveProfile(profile); dm.recordKill(killer?.id ?? null, ME_ID, { weapon: killer?.def.name }); hud.setDead(true, 0, 'Spectating until the round ends'); }
    else hud.setDead(true, RESPAWN_SECONDS);
  }

  function respawn(now) {
    dead = false; deathT = 0; healLeft = 0;
    if (gg) { const s = arena.dmSpawns[Math.floor(Math.random() * arena.dmSpawns.length)]; player.spawn(s.x, s.y, s.z, s.yaw); weapons.setWeapon(1, gg.weaponFor(ME_ID), now, ggWeapon(gg.weaponFor(ME_ID))); }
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
  ratingLine();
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
    let dt = clamp(now - last, 0, MAX_FRAME);
    last = now;
    if (mode === 'lobby') { lobbyFrame(now, dt); return; }

    if ((dm || gg) && !input.locked) {   // pausing freezes the whole match, countdowns included
      deathAt += dt; safeUntil += dt; for (const bot of dmBots) bot.deadAt += dt;
      dt = 0;
    }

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
      const trigger = input.mouseDown(0) && !dmFrozen;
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
        if (dm) { /* spectate: the round flow brings you back */ }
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
    if (mode === 'match' && !net) { grenadeSim.update(dt); gren.syncProjectiles(grenadeSim.list()); }
    gren.update(dt);
    if (player.grapple && player.grapple.anchor) { const hand = new THREE.Vector3(0.22, -0.22, -0.45); gfx.camera.localToWorld(hand); gren.setRope([hand.x, hand.y, hand.z], player.grapple.anchor); } else gren.setRope(null, null);

    // ---- gun game flow ----
    if (gg) {
      ggEvents(gg.update(dt), now);
      profile.stats.playtime += dt;
      if (gg) dmHud.setGunGame(gg.getState(ME_ID), ME_ID, GG_NAMES);
      dmHud.showBoard(input.isDown('Tab'));
    }

    if (pendingLobby) { const msg = pendingLobby; pendingLobby = null; netNotice = msg; const again = dm ? 'deathmatch' : 'gungame'; enterLobby(); showSummary(again); netNoticeUntil = last + 5; gfx.render(); input.endFrame(); return; }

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
    updateBots(dt, now);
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
  window.__arena = { updateBots, player, world: arena.world, input, weapons, dummies, health, hud, fx, vm, me, dmBots, getDm: () => dm, getGg: () => gg, sbStats, isFrozen: () => dmFrozen, enterMatch: (id) => enterMatch(id, performance.now() / 1000), enterLobby, getMode: () => mode, lobby, profile, loadoutUI, isLoadoutOpen: () => loadoutOpen, damagePlayer: (n) => damagePlayer(n, last) };
} catch (e) {
  console.error(e);
  $('error').textContent = 'Failed to start: ' + e.message + ' (Three.js is loaded from a CDN - check your internet connection.)';
}
