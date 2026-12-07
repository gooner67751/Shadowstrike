// Ammo crates, armor pieces, 250 HP and the armor "evade" roll: shared logic + authoritative server.
import { Pickups, PICKUPS, MAX_HP, evadeChance, findPickupSpots, PICKUP_RADIUS } from '../shared/pickups.js';
import { GameRoom } from '../server/GameRoom.js';
import { loadArena } from '../server/world.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const arena = loadArena();

ok(MAX_HP === 250, 'max HP is 250');
ok(PICKUPS.ammo.amount === 20 && PICKUPS.armor.max === 5, 'ammo crate = 20 ammo, armor capped at 5 pieces');
ok(evadeChance(0) === 0 && evadeChance(5) > evadeChance(1) && evadeChance(5) <= 0.5 && evadeChance(9) === evadeChance(5), 'evade chance grows with armor, is slight, and is capped');

const spots = findPickupSpots(arena.world, arena.spawns);
ok(spots.length > 5, `plenty of candidate spots (${spots.length})`);
ok(spots.every((s) => !arena.world.overlaps([s.x, 0.05, s.z], 0.4, 1.7)), 'every spot is open ground (nobody can be stuck in one)');
ok(spots.every((s) => arena.spawns.every((a) => Math.hypot(a.x - s.x, a.z - s.z) >= 3)), 'no pickup right on a spawn point');

// manager
{ let seed = 5; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pk = new Pickups({ spots, rng });
  const count = (t) => pk.items.filter((i) => i.type === t).length;
  ok(count('ammo') === PICKUPS.ammo.count && count('armor') === PICKUPS.armor.count, 'scarce: only a handful on the map');
  ok(new Set(pk.items.map((i) => i.x + ',' + i.z)).size === pk.items.length, 'each on its own spot');
  const it = pk.items[0];
  ok(pk.near([it.x + PICKUP_RADIUS - 0.1, 0, it.z], () => true)?.id === it.id, 'in reach: found'); ok(pk.near([it.x + 3, 0, it.z]) === null, 'out of reach: nothing');
  ok(pk.near([it.x, 0, it.z], () => false) === null, 'can be refused (e.g. already at full armor)');
  pk.take(it.id, 100); ok(!pk.items.some((i) => i.id === it.id), 'taken pickup disappears');
  pk.update(100 + PICKUPS[it.type].respawn - 1); ok(count(it.type) === PICKUPS[it.type].count - 1, 'does not come back early');
  pk.update(100 + PICKUPS[it.type].respawn + 1); ok(count(it.type) === PICKUPS[it.type].count, 'comes back later');
}

// server
const mk = (seq) => { let i = 0; const rng = seq ? () => seq[i++ % seq.length] : Math.random; return new GameRoom({ world: arena.world, spawns: arena.spawns, half: arena.half, rng, dm: { minPlayers: 2, countdown: 0.1 } }); };
const mkConn = () => ({ msgs: [], send(t) { this.msgs.push(JSON.parse(t)); } });
const run = (room, n) => { for (let i = 0; i < n; i++) room.tick(1 / 30); };
{ const room = mk(); const ca = mkConn(), cb = mkConn();
  const A = room.join(ca, { name: 'A', loadout: { primary: 'assault_rifle', secondary: 'pistol' } }), B = room.join(cb, { name: 'B', loadout: { primary: 'smg', secondary: 'pistol' } });
  run(room, 20);
  ok(A.hp === 250 && A.armor === 0, 'players start with 250 HP and no armor');
  ok(ca.msgs.find((m) => m.t === 'welcome').pickups.length === PICKUPS.ammo.count + PICKUPS.armor.count + PICKUPS.grenade.count, 'client is told where the pickups are');
  const at = (type) => room.pickups.items.find((i) => i.type === type);
  // ammo
  const ar = A.slots[1]; ar.reserve = 10; A.slot = 1;
  let c = at('ammo'); A.pos = [c.x, 0, c.z]; run(room, 2);
  ok(ar.reserve === 30, `ammo crate gives 20 ammo (${ar.reserve})`); ok(!room.pickups.items.some((i) => i.id === c.id), 'the crate is gone'); ok(ca.msgs.some((m) => m.t === 'pk' && m.type === 'ammo' && m.amount === 20), 'player is told');
  ar.reserve = ar.def.reserve; c = at('ammo'); A.pos = [c.x, 0, c.z]; A.slots[2].reserve = A.slots[2].def.reserve; run(room, 2);
  ok(room.pickups.items.some((i) => i.id === c.id), 'full on ammo: the crate is left for someone else');
  ar.reserve = ar.def.reserve - 5; run(room, 2); ok(ar.reserve === ar.def.reserve, 'never above the reserve cap');
  // armor
  for (let k = 0; k < 7; k++) { const a = at('armor'); if (!a) { room.time += 200; room.pickups.update(room.time); continue; } A.pos = [a.x, 0, a.z]; run(room, 2); room.time += 200; room.pickups.update(room.time); }
  ok(A.armor === 5, `armor stops at 5 pieces (${A.armor})`);
  ok(ca.msgs.filter((m) => m.t === 'pk' && m.type === 'armor').length === 5, 'exactly 5 armor pickups were consumed');
  // respawn clears armor
  room.dm = room._newRules(); A.armor = 3; room._spawn(A, arena.spawns[0]); ok(A.armor === 0 && ca.msgs.at(-2)?.t === 'armor', 'armor is lost on respawn');
}
// evade: a bullet that is evaded does half damage
{ const hits = (armor, rolls) => {
    const room = mk(rolls); const ca = mkConn(), cb = mkConn();
    const A = room.join(ca, { name: 'A', loadout: { primary: 'assault_rifle', secondary: 'pistol' } }), B = room.join(cb, { name: 'B', loadout: { primary: 'smg', secondary: 'pistol' } });
    run(room, 20); A.pos = [0, 0.1, 16]; B.pos = [0, 0.1, 9]; B.armor = armor;
    room.rng = () => rolls[0];
    const d = [0, (B.pos[1] + 1.0) - (A.pos[1] + 1.65), -7]; const l = Math.hypot(...d);
    room.message(A.id, { t: 'in', x: 0, y: 0.1, z: 16, yaw: 0, pitch: 0, dir: d.map((v) => v / l), trig: true, ads: true }); run(room, 3);
    return { dealt: 250 - B.hp, msg: ca.msgs.find((m) => m.t === 'hit') };
  };
  const none = hits(0, [0.0]), lucky = hits(5, [0.0]), unlucky = hits(5, [0.999]);
  ok(none.dealt > 0 && !none.msg.evaded, `no armor: full damage (${none.dealt})`);
  ok(lucky.msg.evaded >= 1 && lucky.dealt < none.dealt && Math.abs(lucky.dealt - none.dealt / 2) <= 1.5, `armor + good roll: half damage (${lucky.dealt} vs ${none.dealt})`);
  ok(unlucky.dealt === none.dealt, 'armor + bad roll: full damage');
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
