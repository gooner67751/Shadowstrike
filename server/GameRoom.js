// GameRoom: the authoritative server-side game for one lobby (Deathmatch or Gun Game).
// It owns round rules (shared/modes/Deathmatch.js), health, ammo / fire-rate (shared WeaponState) and hit
// detection (shared resolveShot against the exported arena geometry). Clients only send their position, aim and
// button state; they can never say "I hit X" or "I have 999 HP".
import { handleChat } from './chat.js';
import { ACHIEVEMENTS, SKINS, skinUnlocked } from '../shared/cosmetics.js';
import { Deathmatch, assignSpawns } from '../shared/modes/Deathmatch.js';
import { ProfileStore, publicProfile } from './ProfileStore.js';
import { GunGame } from '../shared/modes/GunGame.js';
import { WeaponState } from '../shared/weaponState.js';
import { getWeapon, validForSlot, isPlayableUtility, DEFAULT_LOADOUT } from '../shared/weapons.js';
import { normalize, fireRays, spreadFor, resolveShot, damageFor, playerHitboxes, grappleHit } from '../shared/combat.js';
import { rateMatch, placesFromStandings } from '../shared/rating.js';
import { MoveValidator } from '../shared/movement.js';
import { GrenadeSystem, THROW_CHARGE } from '../shared/projectiles.js';
import { Pickups, findPickupSpots, evadeChance, PICKUPS, MAX_HP } from '../shared/pickups.js';

const lerp = (a, b, t) => a + (b - a) * t;
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const DASH_COOLDOWN = 1.2;   // the client's is 1.5 s; this absorbs lag
export const MAX_SPEED = 9.5;        // m/s: a little above sprint speed, absorbs jitter and jumps
export const ROOM_MIN_PLAYERS = 3;   // a match needs three players
export const ROOM_MAX_PLAYERS = 6;   // and holds six
export const JOIN_WINDOW = 15;       // seconds to wait for more players once the minimum is reached
const MAX_HIT = 400;                  // the biggest single hit the game can produce is a point-blank frag (320)
export const GG_RESPAWN = 3;         // seconds before a Gun Game player comes back
export const EYE = { stand: 1.65, crouch: 1.0 };

export function cleanName(n) {
  const s = String(n ?? '').replace(/[^\x20-\x7e]/g, '').replace(/[\[\]<>]/g, '').trim().slice(0, 16);
  return s || 'Player';
}
export function cleanLoadout(lo = {}) {
  return {
    primary: validForSlot('primary', lo.primary) ? lo.primary : DEFAULT_LOADOUT.primary,
    secondary: validForSlot('secondary', lo.secondary) ? lo.secondary : DEFAULT_LOADOUT.secondary,
    utility1: validForSlot('utility1', lo.utility1) ? lo.utility1 : DEFAULT_LOADOUT.utility1,
    utility2: validForSlot('utility2', lo.utility2) ? lo.utility2 : DEFAULT_LOADOUT.utility2,
  };
}

class ServerPlayer {
  constructor(id, name, loadout, conn) {
    this.id = id; this.name = name; this.loadout = loadout; this.conn = conn;
    this.pos = [0, 0, 0]; this.yaw = 0; this.pitch = 0; this.crouch = false; this.onGround = true;
    this.hp = MAX_HP; this.armor = 0; this.alive = false; this.respawnAt = 0; this.key = null; this.playAcc = 0;
    this.slots = { 1: null, 2: null, 3: null, 4: null }; this.slot = 1; this.heal = null;
    this.in = { trig: false, ads: false, dir: [0, 0, -1], want: 0, reload: false };
    this.dev = false; this.nukeReadyAt = 0; this.tags = []; this.skin = 'default'; this.roundDmg = 0; this.matchDmg = 0; this.hsKills = 0;
    this.adsT = 0; this.bloom = 0; this.boostUntil = 0; this.speedRatio = 0; this.lastInAt = 0; this.eye = EYE.stand; this.mv = null;
  }
  get position() { return { x: this.pos[0], y: this.pos[1], z: this.pos[2] }; }
  getHitboxes() { return playerHitboxes(this.pos[0], this.pos[1], this.pos[2], this.crouch); }
  takeDamage(amount) {
    if (this.dev || !Number.isFinite(amount)) return { killed: false, dealt: 0, hp: this.hp };   // the developer is invulnerable; a broken number never becomes damage
    amount = Math.min(amount, MAX_HIT);                                              // no single hit can be bigger than the strongest real one
    if (!this.alive || amount <= 0) return { killed: false, dealt: 0, hp: this.hp };
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt; this.roundDmg += dealt; this.matchDmg += dealt;        // (achievements: "no damage taken")
    if (this.hp <= 0) { this.hp = 0; this.alive = false; return { killed: true, dealt, hp: 0 }; }
    return { killed: false, dealt, hp: this.hp };
  }
  send(obj) { try { this.conn.send(JSON.stringify(obj)); } catch { /* socket gone */ } }
}

const GRENADE_NAMES = { bounce: 'Ricochet', vortex: 'Vortex Grenade', frag: 'Frag Grenade', shockwave: 'Shockwave Grenade', incendiary: 'Incendiary Grenade', smoke: 'Smoke Grenade', flash: 'Flash Grenade' };

export class GameRoom {
  /** @param {{world:object, spawns:{x,y,z,yaw}[], mode?:'deathmatch'|'gungame', rng?:()=>number, dm?:object}} o */
  constructor({ world, spawns, half = 37, mode = 'deathmatch', rng = Math.random, dm = {}, store = null, party = null }) {
    this.store = store;
    this.party = party;           // private party code (or null for the public rooms). Private matches are unrated and give no stats.           // ProfileStore (server-side saved profiles) or null
    this.mode = mode; this.gg = mode === 'gungame'; this.cfg = { minPlayers: ROOM_MIN_PLAYERS, maxPlayers: ROOM_MAX_PLAYERS, joinWindow: 0, ...dm };
    this.world = world; this.spawns = spawns; this.rng = rng;
    this.dm = this._newRules();      // the shared rules object (Deathmatch or GunGame)
    this.pickups = new Pickups({ spots: findPickupSpots(this.world, this.spawns, { edge: half - 3 }), rng: this.rng });
    this.players = new Map();
    this.time = 0;
    this.grenades = new GrenadeSystem({
      world: this.world,
      getTargets: () => [...this.players.values()].map((q) => ({ id: q.id, pos: q.pos, crouch: q.crouch, alive: q.alive && this.dm.phase === 'live', dir: q.in?.dir })),
      hooks: {
        damage: (id, amount, ownerId, kind) => this._blast(id, amount, ownerId, kind),
        impulse: (id, v) => { const q = this.players.get(id); if (q) { q.boostUntil = this.time + 1.6; q.send({ t: 'impulse', v: v.map((x) => +x.toFixed(2)) }); } },
        push: (id, g, dist, speed) => { const q = this.players.get(id); if (q) { q.boostUntil = this.time + 1.6; q.send({ t: 'push', g: g.map((x) => +x.toFixed(2)), dist, speed }); } },
        pull: (id, g, max, speed) => { const q = this.players.get(id); if (q) { q.boostUntil = this.time + 1.6; q.send({ t: 'pull', g: g.map((x) => +x.toFixed(2)), max, speed }); } },
        flash: (id, sec) => this.players.get(id)?.send({ t: 'flash', s: sec }),
        boom: (b) => this._broadcast({ t: 'boom', kind: b.kind, pos: b.pos.map((x) => +x.toFixed(2)), radius: b.radius, duration: b.duration }),
      },
    }); this.nextId = 1; this.tickNo = 0;
  }

  leavers = [];
  _newRules() { return this.gg ? new GunGame(this.cfg) : new Deathmatch(this.cfg); }
  get size() { return this.players.size; }
  _broadcast(obj, except = null) { for (const p of this.players.values()) if (p !== except) p.send(obj); }

  /** Players can move and shoot while the round is live, and also while waiting for players (free roam: you can move, shoot and throw, but nobody can be hurt). */
  _playing() { return this.dm.phase === 'live' || this.dm.phase === 'waiting'; }
  get _roam() { return this.dm.phase === 'waiting'; }

  _state(id) { const s = this.dm.getState(id); if (this.party) s.party = this.party; return s; }

  join(conn, info = {}) {
    if (this.players.size >= this.cfg.maxPlayers) { try { conn.send(JSON.stringify({ t: 'full', max: this.cfg.maxPlayers })); conn.close?.(1000); } catch {} return null; }
    const id = 'p' + this.nextId++;
    const key = this.store ? this.store.keyOf(info.token) : null;
    const saved = key ? this.store.ensure(key, { username: info.name, loadout: info.loadout })?.profile : null;
    const p = new ServerPlayer(id, cleanName(saved ? saved.username : info.name), cleanLoadout(saved ? saved.loadout : info.loadout), conn);
    p.key = saved && !this.party ? key : null;                  // party members keep their name, but nothing they do is rated or saved
    if (saved) { const c = this.store.cosmetics(key); p.tags = c.tags; p.skin = c.skin; p.dev = this.store.isDev(key); }   // tags and skin come from the saved account, never from the client
    this.players.set(id, p);
    this.dm.addParticipant(id, p.name);
    const ph = this.dm.phase;
    const spawnNow = ph === 'waiting' || ph === 'countdown' || (this.gg && ph === 'live');   // waiting = free roam in the arena
    const s0 = this._randomSpawn(); p.pos = [s0.x, s0.y, s0.z]; p.alive = false;
    p.send({ t: 'welcome', id, name: p.name, mode: this.mode, state: this._state(id), players: this._snapPlayers(), pickups: this.pickups.list() });
    if (spawnNow) this._spawn(p, s0);                          // (after the welcome, so the client is ready for the 'spawn' message)
    if (!this.gg && !p.alive && this.dm.phase === 'live') p.send({ t: 'spectate' });   // joined mid-round: watch until the next one
    this._flush();
    return p;
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.key && p.playAcc > 0) this.store.addStats(p.key, { playtime: p.playAcc });
    // Leaving a match that is under way is a forfeit: the leaver is rated as last place (and gets a loss), so you
    // can't dodge a defeat by quitting. A match is "under way" from the countdown until its final result.
    const inMatch = ['countdown', 'live', 'over'].includes(this.dm.phase) && !this.dm.final;
    const forfeit = inMatch && p.key && this.store?.get(p.key) && !this.store.get(p.key).guest;   // guests are never rated
    if (forfeit && !this.leavers.some((l) => l.key === p.key)) { this.leavers.push({ key: p.key, name: p.name }); this._stat(p, { losses: 1 }, true); }
    this.players.delete(id);
    this.dm.removeParticipant(id);
    this._broadcast({ t: 'left', id });
    // Everybody else left: the last player standing wins by forfeit, so the match ends now (rated) and they go to the lobby.
    if (this.leavers.length && this.players.size > 0 && this.players.size < 2) { this._endByForfeit(); return; }   // only one player left
    if (this.players.size === 0) this.leavers = [];
    this._flush();
  }

  _endByForfeit() {
    this._rateMatch(true);
    const winner = [...this.players.values()][0];
    if (winner) this._stat(winner, { wins: 1, xp: 50 });
    this._broadcast({ t: 'matchover', winnerId: winner?.id ?? null, forfeit: true });
    for (const p of [...this.players.values()]) p.conn.close?.(1000);
    this.dm = this._newRules(); this.leavers = [];
  }

  _randomSpawn() { return this.spawns[Math.floor(this.rng() * this.spawns.length)]; }

  _spawn(p, s) {
    p.pos = [s.x, s.y, s.z]; p.yaw = s.yaw; p.pitch = 0; p.crouch = false;
    p.hp = MAX_HP; p.armor = 0; p.boostUntil = 0; p.alive = true; p.adsT = 0; p.bloom = 0;
    p.mv ||= new MoveValidator(this.world); p.mv.reset(p.pos); p.lastInAt = this.time;
    const lo = this.gg ? { primary: this.dm.weaponFor(p.id), secondary: null } : p.loadout;
    const ws = (id) => (id && (id === lo.primary || id === lo.secondary || isPlayableUtility(id)) ? new WeaponState(getWeapon(id)) : null);
    p.slots = { 1: ws(lo.primary), 2: ws(lo.secondary), 3: ws(lo.utility1), 4: ws(lo.utility2) };
    p.heal = null;
    p.slot = 1; p.slots[1].equip(this.time); p.charging = false; p.charge = 0;
    p.in.trig = false; p.in.reload = false; p.in.want = 0;
    p.send({ t: 'armor', n: 0 });
    p.send({ t: 'spawn', x: s.x, y: s.y, z: s.z, yaw: s.yaw, loadout: lo });
  }

  /** Handle one parsed client message. */
  message(id, m) {
    const p = this.players.get(id);
    if (!p || !m || typeof m !== 'object') return;
    if (m.t === 'in') this._input(p, m);
    else if (m.t === 'ping') p.send({ t: 'pong', c: m.c });
    else if (m.t === 'nuke' && p.dev && this.time >= p.nukeReadyAt) {   // developer power: kills everybody else in the room
      p.nukeReadyAt = this.time + 8;
      this._broadcast({ t: 'nuke', by: p.id, name: p.name });
      if (this.dm.phase === 'live') {
        for (const t of this.players.values()) {
          if (t === p || !t.alive) continue;
          const res = t.takeDamage(MAX_HIT); if (res.dealt <= 0) continue;
          t.send({ t: 'hp', hp: 0, from: p.id, head: false, ev: 0 }); t.respawnAt = this.time + GG_RESPAWN;
          if (res.killed) this.dm.recordKill(p.id, t.id, { weapon: 'NUKE', headshot: false });
        }
        this._flush();
      }
    }
    else if (m.t === 'chat') {                                  // live chat: everyone in this room (match, waiting room or party)
      const r = handleChat(p, m);
      if (r.error) p.send({ t: 'chat', sys: true, text: r.error });
      else if (r.msg) this._broadcast(r.msg);
    }
  }

  _input(p, m) {
    const x = num(m.x, -200, 200), y = num(m.y, -10, 60), z = num(m.z, -200, 200);
    const yaw = num(m.yaw, -1e3, 1e3), pitch = num(m.pitch, -2, 2);
    if (x == null || y == null || z == null || yaw == null || pitch == null) return;
    p.yaw = yaw; p.pitch = pitch; p.crouch = !!m.cr;
    // the camera's real height above the feet (bob, crouch blend), clamped to what a standing / crouching player can have
    const ey = num(m.ey, 0, 3); const lo = p.crouch ? 0.85 : 1.2, hi = p.crouch ? 1.2 : 1.7;
    p.eye = Math.min(hi, Math.max(lo, ey ?? (p.crouch ? EYE.crouch : EYE.stand))); p.onGround = m.air ? false : true;
    // aim direction (already includes recoil on the client); must be a sane unit-ish vector
    if (Array.isArray(m.dir) && m.dir.length === 3 && m.dir.every((v) => Number.isFinite(v))) {
      const l = Math.hypot(...m.dir);
      if (l > 0.5 && l < 1.5) p.in.dir = m.dir.map((v) => v / l);
    }
    p.in.trig = !!m.trig; p.in.ads = !!m.ads;
    if (m.dash && this.time >= (p.dashReadyAt || 0)) { p.dashReadyAt = this.time + DASH_COOLDOWN; p.boostUntil = Math.max(p.boostUntil, this.time + 0.5); }   // a dash: allow the fast move
    if (m.reload) p.in.reload = true;
    if (p.dev && m.fly) p.boostUntil = Math.max(p.boostUntil, this.time + 0.5);          // developer: flying is allowed
    const w = num(m.slot, 0, 4); if (w) p.in.want = Math.round(w);

    // movement is client-side (smooth to play) but fully validated here: speed, walls, flying (shared/movement.js)
    if (!p.alive || !this._playing()) { p.lastInAt = this.time; return; }
    const dt = Math.min(0.25, Math.max(0, this.time - p.lastInAt)); p.lastInAt = this.time;
    const prev = p.pos;
    const res = p.mv.check([x, y, z], dt, p.crouch, this.time < p.boostUntil);
    if (!res.ok) {
      p.rejects = (p.rejects || 0) + 1;
      p.send({ t: 'correct', x: prev[0], y: prev[1], z: prev[2] });     // not a legal move: snap back
      return;
    }
    p.speedRatio = dt > 0 ? Math.min(1.5, Math.hypot(x - prev[0], z - prev[2]) / dt / 5.5) : p.speedRatio;
    p.pos = [x, y, z];
  }

  tick(dt) {
    this.time += dt; this.tickNo++;
    if (this.store) for (const p of this.players.values()) { p.playAcc += dt; if (p.playAcc >= 10) { this._stat(p, { playtime: p.playAcc }); p.playAcc = 0; } }
    this._flushWith(this.dm.update(dt));
    if (this._playing()) {
      for (const p of this.players.values()) {
        if (p.alive) { this._stepHeal(p, dt); this._stepWeapons(p, dt); }
        else if ((this.gg || this._roam) && this.time >= p.respawnAt) this._spawn(p, this._randomSpawn());   // Gun Game: back after a few seconds
      }
      this._stepPickups();
      this.grenades.update(dt, this.time);
    }
    if (this.tickNo % 2 === 0 && this.players.size) {
      const players = this._snapPlayers();
      const gr = this.grenades.list().map((g) => ({ ...g, x: +g.x.toFixed(2), y: +g.y.toFixed(2), z: +g.z.toFixed(2) }));
      for (const p of this.players.values()) p.send({ t: 'snap', state: this._state(p.id), players, gr });
    }
  }

  /** Ammo crates and armor pieces: walk over one to take it (only if it would actually help you). */
  _stepPickups() {
    if (this.pickups.update(this.time)) this._broadcast({ t: 'pickups', list: this.pickups.list() });
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const it = this.pickups.near(p.pos, (c) => (c.type === 'armor' ? p.armor < PICKUPS.armor.max : c.type === 'grenade' ? !!this._grenadeSlot(p) : !!this._ammoTarget(p)));
      if (!it) continue;
      if (it.type === 'armor') { p.armor++; p.send({ t: 'pk', type: 'armor', armor: p.armor }); }
      else if (it.type === 'grenade') { const n = this._grenadeSlot(p); p.slots[n].mag = 1; p.send({ t: 'pk', type: 'grenade', slot: n, name: p.slots[n].def.name }); }
      else {
        const ws = this._ammoTarget(p), add = Math.min(PICKUPS.ammo.amount, ws.def.reserve - ws.reserve);
        ws.reserve += add; p.send({ t: 'pk', type: 'ammo', amount: add, weapon: ws.def.name, slot: p.slots[1] === ws ? 1 : 2 });
      }
      this.pickups.take(it.id, this.time);
      this._broadcast({ t: 'pickups', list: this.pickups.list() });
    }
  }

  /** Grenade pickup: the slot (4, then 3) holding a grenade that has been thrown. */
  _grenadeSlot(p) { for (const n of [4, 3]) { const ws = p.slots[n]; if (ws && ws.def.grenade && ws.mag === 0) return n; } return null; }

  /** Which weapon an ammo crate refills: the one in your hands, else your primary, else your secondary. */
  _ammoTarget(p) {
    const ok = (ws) => ws && !ws.def.melee && !ws.def.heal && ws.def.reserve > 0 && ws.reserve < ws.def.reserve;
    const cur = p.slots[p.slot];
    return ok(cur) ? cur : ok(p.slots[1]) ? p.slots[1] : ok(p.slots[2]) ? p.slots[2] : null;
  }

  _snapPlayers() {
    return [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, tg: p.tags.length ? p.tags : undefined, sk: p.skin !== 'default' ? p.skin : undefined, x: +p.pos[0].toFixed(3), y: +p.pos[1].toFixed(3), z: +p.pos[2].toFixed(3),
      yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3), cr: p.crouch ? 1 : 0, hp: Math.ceil(p.hp), alive: p.alive,
      w: p.slots[p.slot]?.def.id ?? null,
    }));
  }

  /** Med Kit: restore HP over time (server-side, so it can't be faked). */
  _stepHeal(p, dt) {
    if (!p.heal) return;
    const h = Math.min(p.heal.left, p.heal.rate * dt, MAX_HP - p.hp);
    p.hp += h; p.heal.left -= h;
    if (p.hp >= MAX_HP || p.heal.left <= 1e-6) p.heal = null;
    if (this.tickNo % 3 === 0 || !p.heal) p.send({ t: 'hp', hp: Math.ceil(p.hp), heal: true });
  }

  _stepWeapons(p, dt) {
    if (p.dev) for (const ws of Object.values(p.slots)) if (ws && Number.isFinite(ws.def.mag)) { ws.mag = ws.def.mag; if (Number.isFinite(ws.def.reserve)) ws.reserve = ws.def.reserve; }   // developer: unlimited ammo
    const now = this.time;
    if (p.in.want && p.in.want !== p.slot && p.slots[p.in.want]) {
      p.slots[p.slot].cancelReload(); p.charging = false; p.charge = 0; p.slot = p.in.want; p.adsT = 0; p.bloom = 0; p.slots[p.slot].equip(now);
    }
    p.in.want = 0;
    const ws = p.slots[p.slot];
    ws.update(now);
    if (p.in.reload) { ws.startReload(now); p.in.reload = false; }
    const tgt = p.in.ads && ws.canAds ? 1 : 0, step = dt / Math.max(0.01, ws.def.ads.time);
    p.adsT = tgt > p.adsT ? Math.min(tgt, p.adsT + step) : Math.max(tgt, p.adsT - step);
    if (ws.def.grenade && (p.charging || (p.in.trig && ws.mag > 0 && ws.state === 'idle'))) {
      // grenades: hold to charge the throw, release to throw (the power is measured here, so it can't be faked)
      if (p.in.trig && ws.mag > 0) { p.charging = true; p.charge = Math.min(THROW_CHARGE, (p.charge || 0) + dt); }
      else {
        const power = Math.min(1, (p.charge || 0) / THROW_CHARGE); p.charging = false; p.charge = 0;
        const g = ws.pollFire(now, true); ws.pollFire(now, false);
        for (const t of g.shots) { if (!p.alive || ws !== p.slots[p.slot]) break; this._fire(p, ws, power); }
      }
      p.bloom = Math.max(0, p.bloom - ws.def.spread.recover * dt);
      return;
    }
    const pf = ws.pollFire(now, p.in.trig);
    if (pf.dry) ws.startReload(now);
    for (const t of pf.shots) { if (!p.alive || ws !== p.slots[p.slot]) break; this._fire(p, ws); }
    if (pf.shots.length && ws.mag === 0) ws.startReload(now);
    p.bloom = Math.max(0, p.bloom - ws.def.spread.recover * dt);
  }

  _fire(p, ws, power = 0.4) {
    const def = ws.def;
    if (def.heal) {                                     // Med Kit
      if (p.hp >= MAX_HP || p.heal) { ws.mag = Math.min(def.mag, ws.mag + 1); return; }   // nothing to heal: keep the charge
      p.heal = { left: def.heal.total, rate: def.heal.total / def.heal.time };
      return;
    }
    const origin = [p.pos[0], p.pos[1] + p.eye, p.pos[2]];
    if (def.grenade) { this.grenades.throw(p.id, def.grenade.kind, origin, normalize(p.in.dir), power); return; }       // the grenade simulation does the rest
    if (def.grapple) {                                  // Grappling hook: if the hook finds a surface, the server allows a fast pull for a while
      const g = grappleHit(this.world, [...this.players.values()].filter((t) => t !== p && t.alive), this.grenades.list(), origin, normalize(p.in.dir), def.grapple.range, p);
      if (g) p.boostUntil = this.time + Math.min(def.grapple.maxTime, g.dist / def.grapple.speed + 0.5);
      return;
    }
    const spread = spreadFor(def, { ads: p.adsT, bloom: p.bloom, speedRatio: p.speedRatio, onGround: p.onGround, crouching: p.crouch });
    const dirs = fireRays(def, p.in.dir, spread, this.rng);
    if (def.bounce) {                                   // Ricochet: a slow bullet the grenade simulation moves and bounces
      p.bloom = Math.min(def.spread.max, p.bloom + def.spread.perShot);
      this.grenades.shoot(p.id, origin, normalize(dirs[0]), { ...def.bounce, damage: def.damage, headMult: def.headMult });
      this._broadcast({ t: 'shot', id: p.id, o: origin.map((v) => +v.toFixed(2)), ends: [], w: def.id }, p);
      return;
    }
    const targets = [...this.players.values()].filter((t) => t !== p && t.alive);
    const roam = this._roam;
    p.bloom = Math.min(def.spread.max, p.bloom + def.spread.perShot);
    const per = new Map(), ends = [];
    for (const d of dirs) {
      const hit = resolveShot(this.world, targets, origin, d, def.range.max, p);
      ends.push(hit.point.map((v) => +v.toFixed(2)));
      if (hit.type === 'target') {
        let a = per.get(hit.target);
        if (!a) per.set(hit.target, (a = { damage: 0, head: false, point: hit.point }));
        let dmg = damageFor(def, hit.dist, hit.zone);
        if (hit.target.armor > 0 && this.rng() < evadeChance(hit.target.armor)) { dmg = Math.max(1, Math.round(dmg / 2)); a.evaded = (a.evaded || 0) + 1; }   // armor: this bullet only does half damage
        a.damage += dmg;
        if (hit.zone === 'head') a.head = true;
        a.point = hit.point;
      }
    }
    this._broadcast({ t: 'shot', id: p.id, o: origin.map((v) => +v.toFixed(2)), ends, w: def.id }, p);

    if (roam) return;                                            // waiting room: shots fly, nobody gets hurt
    for (const [target, a] of per) {
      const res = target.takeDamage(a.damage);
      if (res.dealt <= 0) continue;
      if (!roam) this._stat(p, { damage: res.dealt }, true);
      target.send({ t: 'hp', hp: Math.ceil(res.hp), from: p.id, head: a.head, ev: a.evaded || 0 });
      p.send({ t: 'hit', victim: target.id, damage: res.dealt, evaded: a.evaded || 0, head: a.head, killed: res.killed, point: a.point.map((v) => +v.toFixed(2)) });
      if (res.killed) { target.respawnAt = this.time + GG_RESPAWN; if (!roam) this.dm.recordKill(p.id, target.id, { weapon: def.name, headshot: a.head }); }   // free roam: no score
    }
    this._flush();
  }

  /** Explosion / fire damage (grenades). Same bookkeeping as a bullet kill. */
  _blast(victimId, amount, ownerId, kind) {
    const target = this.players.get(victimId), owner = this.players.get(ownerId);
    if (!target || !target.alive || this.dm.phase !== 'live') return;     // (waiting room: grenades still push you around, but never hurt)
    const roam = false;
    const res = target.takeDamage(amount);
    if (res.dealt <= 0) return;
    const name = GRENADE_NAMES[kind] || kind;
    if (owner && owner !== target && !roam) this._stat(owner, { damage: res.dealt }, true);
    target.send({ t: 'hp', hp: Math.ceil(res.hp), from: ownerId, head: false, ev: 0 });
    if (owner && owner !== target) owner.send({ t: 'hit', victim: victimId, damage: res.dealt, evaded: 0, head: false, killed: res.killed, point: target.pos.map((v, i) => +(v + (i === 1 ? 1 : 0)).toFixed(2)) });
    if (res.killed) { target.respawnAt = this.time + GG_RESPAWN; if (!roam) { this.dm.recordKill(ownerId, victimId, { weapon: name, headshot: false }); this._flush(); } }
  }

  /** Add to a player's saved stats and tell them their new totals. */
  _stat(p, delta, quiet = false) {
    if (!p || !p.key) return;
    const st = this.store.addStats(p.key, delta);
    if (st && !quiet) p.send({ t: 'profile', stats: st });
  }

  /** End of a match: update everyone's rating (FIDE-style Elo, see shared/rating.js) from the final standings. */
  _rateMatch(forfeit = false) {
    if (!this.store) { this.leavers = []; return; }
    const standings = this.dm.standings();
    const places = placesFromStandings(standings);
    const gone = new Set(this.leavers.map((l) => l.key));
    const rated = [], seen = new Set();
    for (const s of standings) {                                   // everyone still here, by final placement (a rejoined leaver doesn't count twice)
      const p = this.players.get(s.id); const prof0 = p?.key && !gone.has(p.key) ? this.store.get(p.key) : null, prof = prof0 && !prof0.guest ? prof0 : null;     // guests are never rated
      if (prof && !seen.has(p.key)) { seen.add(p.key); rated.push({ id: s.id, key: p.key, rating: prof.rating, games: prof.games, place: places.get(s.id), rounds: s.wins ?? 0 }); }
    }
    const worst = rated.length ? Math.max(...rated.map((r) => r.place)) + 1 : 1;
    for (const l of this.leavers) {                                 // everyone who quit: joint last place
      const prof = this.store.get(l.key);
      if (prof && !prof.guest) rated.push({ id: 'left:' + l.key, key: l.key, rating: prof.rating, games: prof.games, place: worst, left: true });
    }
    this.leavers = [];
    if (rated.length < 2 || !rated.some((r) => !r.left)) return;
    const result = rateMatch(rated);
    for (const r of rated) {
      const { delta, rating } = result.get(r.id);
      const before = this.store.get(r.key)?.peak || 0;
      const now = this.store.applyRating(r.key, rating);
      if (!r.left && now.peak > before) { const sk = SKINS.filter((s) => s.req?.rating && s.req.rating > before && s.req.rating <= now.peak).map((s) => s.id); if (sk.length) this.players.get(r.id)?.send({ t: 'unlock', skins: sk }); const pl = this.players.get(r.id); if (pl) pl.tags = this.store.cosmetics(r.key).tags; }
      if (!r.left) this.players.get(r.id)?.send({ t: 'rating', rating: now.rating, games: now.games, delta, place: r.place, of: rated.length, rounds: r.rounds, forfeit: forfeit || undefined });
    }
  }

  /** Achievement rules, checked on every game event. */
  _achievements(e) {
    const P = (id) => this.players.get(id);
    if (e.type === 'elimination' && e.killerId && e.killerId !== e.victimId) {
      const k = P(e.killerId);
      if (k && e.headshot && ++k.hsKills >= 5) this._award(k, 'hunter');
    } else if (e.type === 'roundEnd' && e.winnerId != null && !this.gg) {
      const w = P(e.winnerId); if (w && w.roundDmg === 0) this._award(w, 'flawless_round');
    } else if (e.type === 'matchEnd' && e.winnerId != null && this.gg) {
      this._award(P(e.winnerId), 'gg_win'); this._award(P(e.winnerId), 'match_win');
      for (const p of this.players.values()) p.hsKills = 0;
    } else if (e.type === 'seriesEnd' && e.winnerId != null && !this.gg) {
      const w = P(e.winnerId); this._award(w, 'match_win'); if (w && w.matchDmg === 0) this._award(w, 'untouchable');
      for (const p of this.players.values()) { p.hsKills = 0; p.matchDmg = 0; }
    }
    if (e.type === 'roundCountdown') for (const p of this.players.values()) p.roundDmg = 0;
  }

  _flush() { this._flushWith(this.dm.update(0)); }

  /** Give a saved player an achievement (once) and tell them which skins that unlocks. */
  _award(p, id) {
    if (!p || !p.key || !this.store.award(p.key, id)) return;
    const prof = this.store.get(p.key), skins = SKINS.filter((s) => s.req?.ach === id && skinUnlocked(s, prof)).map((s) => s.id);
    const c = this.store.cosmetics(p.key); p.tags = c.tags;
    p.send({ t: 'unlock', ach: id, skins });
  }

  _recordEvent(e) {
    if (!this.store) return;
    this._achievements(e);
    if (e.type === 'elimination') {
      if (e.killerId) this._stat(this.players.get(e.killerId), { kills: 1, xp: 10 });
      if (!e.left) this._stat(this.players.get(e.victimId), { deaths: 1 });
    } else if (e.type === 'roundEnd' || e.type === 'matchEnd') {    // Deathmatch round / Gun Game ladder
      for (const p of this.players.values()) {
        if (e.winnerId == null) this._stat(p, { xp: 5 });
        else if (p.id === e.winnerId) this._stat(p, { wins: 1, xp: 50 });
        else this._stat(p, { losses: 1, xp: 10 });
      }
    }
  }

  _flushWith(events) {
    for (const e of events) {
      this._broadcast({ t: 'ev', e });
      this._recordEvent(e);
      if (e.type === 'elimination' && this.gg && e.killerId) {      // promoted: new weapon, fully loaded
        const k = this.players.get(e.killerId), id = this.dm.weaponFor(e.killerId);
        if (k && k.alive && id) { k.slots[1] = new WeaponState(getWeapon(id)); k.slot = 1; k.slots[1].equip(this.time); k.send({ t: 'weapon', id }); }
      }
      if (e.type === 'seriesOver') {                                // someone reached 3 wins: everyone goes back to the lobby
        this._rateMatch();
        this._broadcast({ t: 'matchover', winnerId: e.winnerId });
        for (const p of [...this.players.values()]) p.conn.close?.(1000);
        this.dm = this._newRules();
        continue;
      }
      if (e.type === 'roundCountdown' || e.type === 'countdown') {
        const ids = [...this.players.keys()];
        const spawns = assignSpawns(ids, this.spawns, this.rng);
        this.grenades.clear(); this.pickups.reset(this.time); this._broadcast({ t: 'pickups', list: this.pickups.list() });
        for (const p of this.players.values()) this._spawn(p, spawns.get(p.id));
      }
    }
  }
}
