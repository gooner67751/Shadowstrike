// Knife + Med Kit: shared definitions, client weapon manager, and the authoritative server.
import { getWeapon, isPlayableUtility, PRIMARIES, SECONDARIES, WEAPON_LIST } from '../shared/weapons.js';
import { WeaponState } from '../shared/weaponState.js';
import { WeaponManager } from '../public/js/combat/WeaponManager.js';
import { CollisionWorld } from '../public/js/world/Collision.js';
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

// ---- definitions
ok(isPlayableUtility('knife') && isPlayableUtility('med_kit') && isPlayableUtility('frag_grenade') && !isPlayableUtility('grappling_hook') && !isPlayableUtility('hacker'), 'all utilities are playable');
ok(!PRIMARIES.some((w) => w.id === 'knife') && !SECONDARIES.some((w) => w.id === 'med_kit') && WEAPON_LIST.length === 11, 'utilities do not leak into the weapon lists');
const knife = getWeapon('knife'), kit = getWeapon('med_kit');
ok(knife.melee && Math.ceil(100 / knife.damage) === 2 && knife.range.max < 3, 'knife: 2 stabs kill, very short range');
ok(kit.heal.total === 60 && kit.heal.time === 4, 'med kit: 60 HP over 4 s');
const ks = new WeaponState(knife); let shots = 0; for (let t = 0; t < 3; t += 0.01) { ks.state = 'idle'; shots += ks.pollFire(t, Math.floor(t * 4) % 2 === 0 && (t * 100) % 25 < 1).shots.length; }
ok(ks.mag === 1, 'knife never uses up its "magazine"');

// ---- client weapon manager (offline): knife damages at 2 m, not at 4 m, not through walls; med kit heals only when hurt
const mkTarget = (x, z) => ({ hp: 100, get alive() { return this.hp > 0; }, getHitboxes: () => [{ zone: 'body', min: [x - 0.4, 0, z - 0.22], max: [x + 0.4, 1.45, z + 0.22] }, { zone: 'head', min: [x - 0.15, 1.45, z - 0.15], max: [x + 0.15, 1.75, z + 0.15] }],
  takeDamage(a) { const d = Math.min(this.hp, a); this.hp -= d; return { killed: this.hp <= 0, dealt: d, hp: this.hp, max: 100 }; } });
{ const world = new CollisionWorld(); const near = mkTarget(0, -2), far = mkTarget(0, -4);
  let healed = 0; const w = new WeaponManager({ world, targets: [near, far], hooks: { onHeal: () => healed++ }, owner: {} });
  w.setLoadout({ primary: 'assault_rifle', secondary: 'pistol', utility1: 'knife', utility2: 'frag_grenade' }, 0);
  ok(w.slots[3]?.def.id === 'knife' && w.slots[4]?.def.id === 'frag_grenade', 'slot 3 = knife, slot 4 = frag grenade');
  const aim = { origin: [0, 1.4, 0], dir: [0, 0, -1] };
  w.update(0.016, 1, { slot: 3 }, aim, {}); ok(w.slot === 3, 'key 3 switches to the knife');
  let t = 2; const stab = () => { w.update(0.016, t, { trigger: true }, aim, { hurt: false }); t += 0.016; w.update(0.016, t, { trigger: false }, aim, {}); t += 0.7; };
  stab(); ok(near.hp === 45 && far.hp === 100, 'stab hits the target 2 m away, not the one at 4 m');
  stab(); ok(near.hp <= 0, 'second stab kills');
  ok(w.stats.kills === 1, 'knife kill counted in stats'); }
{ const world = new CollisionWorld(); world.addBox([-3, 0, -1.6], [3, 3, -1.4], 'wall'); const behind = mkTarget(0, -2);
  const w = new WeaponManager({ world, targets: [behind], owner: {} }); w.setLoadout({ primary: 'assault_rifle', secondary: 'pistol', utility1: 'knife' }, 0);
  const aim = { origin: [0, 1.4, 0], dir: [0, 0, -1] }; w.update(0.016, 1, { slot: 3 }, aim, {}); w.update(0.016, 2, { trigger: true }, aim, {});
  ok(behind.hp === 100, 'knife cannot stab through a wall'); }
{ let healed = 0; const w = new WeaponManager({ world: new CollisionWorld(), targets: [], hooks: { onHeal: () => healed++ }, owner: {} });
  w.setLoadout({ primary: 'assault_rifle', secondary: 'pistol', utility1: 'med_kit' }, 0);
  const aim = { origin: [0, 1.4, 0], dir: [0, 0, -1] }; w.update(0.016, 1, { slot: 3 }, aim, {});
  w.update(0.016, 2, { trigger: true }, aim, { hurt: false }); w.update(0.016, 2.1, { trigger: false }, aim, {});
  ok(healed === 0 && w.current.mag === 1, 'at full health the med kit is not used up');
  w.update(0.016, 3, { trigger: true }, aim, { hurt: true }); w.update(0.016, 3.1, { trigger: false }, aim, {});
  ok(healed === 1 && w.current.mag === 0, 'when hurt it is used (one charge)');
  w.update(0.016, 5, { trigger: true }, aim, { hurt: true }); ok(healed === 1, 'only one use per life'); w.refillAll(); ok(w.current.mag === 1, 'refilled on respawn'); }

// ---- server: authoritative knife + med kit
{ const arena = loadArena();
  const room = new GameRoom({ world: arena.world, spawns: arena.spawns, dm: { minPlayers: 2, countdown: 0.1 } });
  const mkConn = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); } });
  const ca = mkConn(), cb = mkConn();
  const A = room.join(ca, { name: 'A', loadout: { primary: 'assault_rifle', secondary: 'pistol', utility1: 'knife', utility2: 'smoke_grenade' } });
  const B = room.join(cb, { name: 'B', loadout: { primary: 'smg', secondary: 'pistol', utility1: 'med_kit' } });
  for (let i = 0; i < 20; i++) room.tick(1 / 30);
  ok(room.dm.phase === 'live', 'round live');
  ok(A.slots[3]?.def.id === 'knife' && A.slots[4]?.def.id === 'smoke_grenade' && B.slots[3]?.def.id === 'med_kit', 'server builds slots 3 and 4 from the validated loadout');
  const place = (p, x, z) => { p.pos = [x, 0.1, z]; p.budget = 6; };
  const input = (p, o) => room.message(p.id, { t: 'in', x: p.pos[0], y: p.pos[1], z: p.pos[2], yaw: 0, pitch: 0, dir: [0, 0, -1], slot: 3, ...o });
  const run = (n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); };
  place(A, 0, 16); place(B, 0, 14);            // 2 m apart, open lane; eye heights differ slightly, aim at chest
  const toB = () => { const d = [0, (B.pos[1] + 1.0) - (A.pos[1] + 1.65), -2]; const l = Math.hypot(...d); return d.map((v) => v / l); };
  input(A, { trig: false, dir: toB() }); run(14);   // equip slot 3
  input(A, { trig: true, dir: toB() }); run(2); input(A, { trig: false, dir: toB() }); run(2);
  ok(B.hp === 195, `server: one knife stab = 55 damage (hp ${B.hp})`);
  ok(A.slots[3].mag === 1, 'server: knife keeps its charge');
  // too far: 4 m
  place(B, 0, 12); const hp0 = B.hp; input(A, { trig: true, dir: [0, 0, -1] }); run(2); input(A, { trig: false }); run(20);
  ok(B.hp === hp0, 'server: knife has no reach beyond ~2.4 m');
  // B heals
  place(B, 30, 30); input(B, { slot: 3, trig: false }); run(20); input(B, { slot: 3, trig: true }); run(2); input(B, { slot: 3, trig: false });
  ok(B.heal && B.slots[3].mag === 0, 'server: med kit starts healing and uses its charge');
  run(15); ok(B.hp > 195 && B.hp < 250, `server: healing is gradual (hp ${B.hp})`);
  run(30 * 5); ok(B.hp === 250 && !B.heal, `server: fully healed (capped at 250 max HP)`);
  B.hp = 50; input(B, { slot: 3, trig: true }); run(2); input(B, { slot: 3, trig: false }); run(5); ok(!B.heal && B.hp === 50, 'server: second use refused (one per life)');
  ok(cb.msgs.some((m) => m.t === 'hp' && m.heal), 'server: client is told about each healing step');
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
