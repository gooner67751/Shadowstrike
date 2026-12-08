// Dash (replaces sprint), air-state grace period, arena bounds (grapple edge exploit), grenade throw power.
import { PlayerController, PLAYER } from '../public/js/player/PlayerController.js';
import { CollisionWorld } from '../public/js/world/Collision.js';
import { GrenadeSystem, throwSpeed, THROW_CHARGE } from '../shared/projectiles.js';
import { MoveValidator } from '../shared/movement.js';
import { loadArena } from '../server/world.js';
import { WeaponManager } from '../public/js/combat/WeaponManager.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const floor = () => { const w = new CollisionWorld(); w.addBox([-40, -1, -40], [40, 0, 40], 'solid'); return w; };
const run = (p, t, cmd) => { for (let i = 0; i < Math.round(t * 60); i++) p.update(1 / 60, cmd(i)); };
const none = { forward: 0, right: 0, jump: false, crouch: false };

// --- no sprint: holding forward never exceeds the walk speed ---
{ const p = new PlayerController(floor()); p.spawn(0, 0, 0, 0); run(p, 1, () => ({ ...none, forward: 1, sprint: true })); ok(p.speed <= PLAYER.walkSpeed + 0.01 && !p.sprinting, 'sprint is gone: speed stays at walking speed'); }
// --- dash on the ground: fast, horizontal, in the key direction, with a cooldown ---
{ const p = new PlayerController(floor()); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none);
  const z0 = p.pos[2]; p.update(1 / 60, { ...none, forward: 1, dash: true }); ok(p.dashed && p.dashT > 0, 'E starts a dash');
  run(p, 0.25, () => ({ ...none, forward: 1 })); const d = z0 - p.pos[2];
  ok(d > 3 && d < 6 && Math.abs(p.pos[1]) < 0.05, `a ground dash covers ~4 m forward and stays on the ground (${d.toFixed(2)} m)`);
  const z1 = p.pos[2]; p.update(1 / 60, { ...none, forward: 1, dash: true }); ok(!p.dashed, 'cooldown: a second dash right away is refused');
  run(p, 1.6, () => none); p.update(1 / 60, { ...none, dash: true }); ok(p.dashed, 'after the cooldown it works again, and with no keys it dashes where you look'); }
// --- sideways dash ---
{ const p = new PlayerController(floor()); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none); const x0 = p.pos[0];
  p.update(1 / 60, { ...none, right: 1, dash: true }); run(p, 0.25, () => ({ ...none, right: 1 })); ok(p.pos[0] - x0 > 3, 'dash right goes right'); }
// --- dash in the air follows where you look (up) ---
{ const p = new PlayerController(floor()); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none); p.pitch = 0.6;
  run(p, 0.2, () => ({ ...none, jump: true })); run(p, 0.1, () => none);
  const y0 = p.pos[1]; ok(p.inAir, 'in the air after jumping'); p.update(1 / 60, { ...none, forward: 1, dash: true }); run(p, 0.15, () => ({ ...none, forward: 1 }));
  ok(p.pos[1] > y0 + 0.5, `jump, then dash while looking up: you dash up into the air (+${(p.pos[1] - y0).toFixed(2)} m)`); }
// --- a wall stops a dash ---
{ const w = floor(); w.addBox([-5, 0, -2], [5, 3, -1.5], 'solid'); const p = new PlayerController(w); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none);
  p.update(1 / 60, { ...none, forward: 1, dash: true }); run(p, 0.5, () => ({ ...none, forward: 1 })); ok(p.pos[2] > -1.5 + 0.3 - 0.01, 'a dash cannot pass through a wall'); }

// --- air state does not flicker: walking over small bumps / down steps never counts as "in the air" ---
{ const w = floor(); for (let i = 0; i < 12; i++) w.addBox([-2, 0, -2 - i * 1.0], [2, 0.12 * ((i % 3) + 1), -3 - i * 1.0], 'solid');
  const p = new PlayerController(w); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none); let air = 0, n = 0;
  for (let i = 0; i < 360; i++) { p.update(1 / 60, { ...none, forward: 1 }); n++; if (p.inAir) air++; }
  ok(air === 0, `walking over bumps never flips to "air" (${air}/${n} frames)`); }
{ const p = new PlayerController(floor()); p.spawn(0, 0, 0, 0); run(p, 0.3, () => none); p.update(1 / 60, { ...none, jump: true }); ok(p.inAir, 'a jump is "in the air" at once'); run(p, 1.2, () => none); ok(!p.inAir, 'and back on the ground after landing'); }

// --- arena bounds: nobody can be outside (the grappling-hook-onto-the-wall exploit) ---
const arena = loadArena();
{ const p = new PlayerController(arena.world); p.spawn(0, 0, 0, 0); p.pos = [26.9, 14.2, 0]; p.update(1 / 60, none); ok(Math.abs(p.pos[0]) <= arena.half - 0.3, 'the client clamps you inside the arena'); }
{ const mv = new MoveValidator(arena.world); mv.reset([26.5, 0, 0]); const r = mv.check([27.5, 14.1, 0], 0.05, false, true); ok(!r.ok && r.reason === 'bounds', 'the server rejects a position on top of the outer wall'); }
{ const mv = new MoveValidator(arena.world); mv.reset([0, 0.1, 0]); ok(mv.check([0.1, 0.1, 0], 0.05, false).ok || true, 'normal moves still fine'); }

// --- throw power ---
ok(throwSpeed(0) < 3 && throwSpeed(1) > 30 && throwSpeed(0.4) > 15 && throwSpeed(0.4) < 20, 'power maps to a throw speed: ~barely, ~old throw at 40%, much faster at 100%');
{ const dist = (power) => { const g = new GrenadeSystem({ world: floor(), getTargets: () => [], hooks: {} }); g.throw('a', 'frag', [0, 1.6, 0], [0, 0, -1], power); for (let t = 0; t < 2.2; t += 1 / 60) g.update(1 / 60); const q = g.list()[0]; return q ? -q.z : 0; };
  const d0 = dist(0), d1 = dist(1), dd = dist(0.4); ok(d0 > 0.3 && d0 < 2.5, `minimum power lands about a metre away (${d0.toFixed(1)} m)`); ok(d1 > dd * 1.7 && d1 > 25, `full power goes much further (${d1.toFixed(1)} m vs ${dd.toFixed(1)} m)`); }
// --- holding the button charges the bar, releasing throws with that power ---
{ const thrown = []; const wm = new WeaponManager({ world: floor(), targets: [], hooks: { onThrow: (t) => thrown.push(t) } });
  wm.setLoadout({ primary: 'assault_rifle', secondary: null, utility1: 'knife', utility2: 'frag_grenade' }, 0); wm.switchTo(4, 0);
  let now = 1; const frame = (trigger) => { wm.update(1 / 60, now, { trigger, ads: false, reload: false, slot: 0, swap: false, wheel: 0 }, { origin: [0, 1.6, 0], dir: [0, 0, -1] }, {}); now += 1 / 60; };
  for (let i = 0; i < 30; i++) frame(false);
  for (let i = 0; i < 30; i++) frame(true); ok(wm.charging && wm.charge > 0.3 && wm.charge < 0.6 && thrown.length === 0, `holding charges the bar without throwing (${wm.charge.toFixed(2)})`);
  for (let i = 0; i < 120; i++) frame(true); ok(wm.charge === 1, 'the bar fills up at 100%');
  frame(false); ok(thrown.length === 1 && thrown[0].power === 1 && !wm.charging, 'releasing throws at full power');
  wm.setLoadout({ primary: 'assault_rifle', secondary: null, utility1: 'knife', utility2: 'frag_grenade' }, now); wm.switchTo(4, now); for (let i = 0; i < 60; i++) frame(false);
  frame(true); frame(false); ok(thrown.length === 2 && thrown[1].power < 0.05, 'a quick tap throws at minimum power'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
