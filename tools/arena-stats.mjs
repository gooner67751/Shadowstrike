// Arena coverage + connectivity report: how much floor is blocked, and can every spawn reach every other one?
import { buildArenaForCompare } from './_cmp.mjs';
const world = await buildArenaForCompare();
const spawns = JSON.parse((await import('node:fs')).readFileSync(new URL('../shared/arenaWorld.json', import.meta.url))).dmSpawns;
const data = JSON.parse((await import('node:fs')).readFileSync(new URL('../shared/arenaWorld.json', import.meta.url)));
const HALF = data.half, N = HALF * 2 + 2, cell = 1, o = -HALF - 1;
let blocked = 0, total = 0; const free = new Uint8Array(N * N);
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const x = o + i + 0.5, z = o + j + 0.5;
  const solid = world.overlaps([x, 0.05, z], 0.3, 1.7);        // a player standing here would be stuck
  free[i * N + j] = solid ? 0 : 1;
  if (Math.abs(x) < HALF && Math.abs(z) < HALF) { total++; if (world.boxes.some((b) => b.max[1] > 0.5 && b.tag !== 'ramp-skirt' && x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2] && b.max[0] - b.min[0] < 100)) blocked++; }
}
const idx = (x, z) => Math.floor(x - o) * N + Math.floor(z - o);
const seen = new Uint8Array(N * N); const st = [idx(spawns[0].x, spawns[0].z)]; seen[st[0]] = 1;
while (st.length) { const c = st.pop(), i = Math.floor(c / N), j = c % N; for (const [di, dj] of [[1,0],[-1,0],[0,1],[0,-1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue; const k = a * N + b; if (!seen[k] && free[k]) { seen[k] = 1; st.push(k); } } }
const unreachable = spawns.filter((s) => !seen[idx(s.x, s.z)]);
console.log(`blocked ${(100 * blocked / total).toFixed(1)}% of the floor; spawns unreachable: ${unreachable.length}/${spawns.length}`);
let freeCells = 0, reach = 0; for (let k = 0; k < N * N; k++) { if (free[k]) { freeCells++; if (seen[k]) reach++; } }
console.log(`open ground reachable from spawn 0: ${reach}/${freeCells}`);
process.exit(unreachable.length || reach < freeCells * 0.97 ? 1 : 0);
