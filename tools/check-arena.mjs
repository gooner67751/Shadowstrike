// `npm run check` - builds the arena AND the lobby headlessly and verifies each:
//   1. No two surfaces share the same flat face (z-fighting / flicker).
//   2. Spawn points are clear.
//   3. Reports solids that interpenetrate (informational).
import { register } from 'node:module';
register('./loader.mjs', import.meta.url);
const ctx = new Proxy(function () {}, { get: () => ctx, apply: () => ctx, set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };

const { buildTestArena } = await import('../public/js/world/TestArena.js');
const { buildLobby } = await import('../public/js/world/Lobby.js');
const { meshes, Scene, BoxGeometry } = await import('./three-stub.mjs');
const { PLAYER } = await import('../public/js/player/PlayerController.js');
const { DEFAULT_LOADOUT } = await import('../shared/weapons.js');

const EPS = 1e-3;
const fmt = (b) => `${b.name} [${b.min.map((v) => +v.toFixed(2))} -> ${b.max.map((v) => +v.toFixed(2))}]`;

function check(label, build, spawnsOf) {
  meshes.length = 0;
  const built = build();
  const { world } = built;
  const items = [];
  world.boxes.forEach((b, i) => { if (b.tag !== 'ramp-skirt') items.push({ name: `solid#${i}`, min: b.min, max: b.max }); });
  for (const m of meshes) {
    if (m.geometry?.constructor === BoxGeometry && m.material?.basic) {
      const { w, h, d } = m.geometry.params, p = m.position;
      items.push({ name: `strip@(${p.x},${p.y},${p.z})`, min: [p.x - w / 2, p.y - h / 2, p.z - d / 2], max: [p.x + w / 2, p.y + h / 2, p.z + d / 2] });
    }
  }
  world.ramps.forEach((r, i) => {
    const lo = [0, 0, 0], hi = [0, 0, 0];
    lo[r.axis] = r.aMin; hi[r.axis] = r.aMax;
    const c = r.axis === 0 ? 2 : 0;
    lo[c] = r.cMin; hi[c] = r.cMax; lo[1] = r.y0; hi[1] = r.y0 + r.rise;
    items.push({ name: `ramp#${i}`, min: lo, max: hi, ramp: true });
  });
  let zfight = 0, intersect = 0, bad = 0;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.ramp && b.ramp) continue;
    for (let k = 0; k < 3; k++) for (const side of ['min', 'max']) {
      if (Math.abs(a[side][k] - b[side][k]) > EPS) continue;
      if ((a.ramp || b.ramp) && k === 1) continue;
      const o = [0, 1, 2].filter((x) => x !== k);
      const ov = o.map((x) => Math.min(a.max[x], b.max[x]) - Math.max(a.min[x], b.min[x]));
      if (ov[0] > 1e-3 && ov[1] > 1e-3) { zfight++; console.log(`[${label}] Z-FIGHT axis ${'xyz'[k]} ${side}: ${fmt(a)} <> ${fmt(b)}`); }
    }
    const vo = [0, 1, 2].map((x) => Math.min(a.max[x], b.max[x]) - Math.max(a.min[x], b.min[x]));
    if (vo.every((v) => v > 1e-3) && !a.ramp && !b.ramp && !a.name.startsWith('strip') && !b.name.startsWith('strip')) {
      intersect++; console.log(`[${label}] overlap ${fmt(a)} <> ${fmt(b)}`);
    }
  }
  for (const s of spawnsOf(built)) {
    if (world.overlaps([s.x, s.y, s.z], PLAYER.halfWidth, PLAYER.heightStand)) { console.log(`[${label}] BLOCKED SPAWN`, s); bad++; }
  }
  console.log(`${label}: ${items.length} surfaces, ${zfight} z-fighting, ${intersect} overlapping, ${bad} blocked spawns`);
  return zfight + bad;
}

let fails = 0;
fails += check('arena', () => buildTestArena(new Scene()), (a) => [...a.spawnPoints, ...a.dmSpawns]);
fails += check('lobby', () => buildLobby(new Scene(), { loadout: DEFAULT_LOADOUT, username: 'Test', stats: { xp: 0, kills: 0, deaths: 0, wins: 0, losses: 0, damage: 0, playtime: 0 } }), (l) => [l.spawn]);
process.exit(fails ? 1 : 0);
