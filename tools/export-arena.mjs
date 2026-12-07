// Exports the arena's collision geometry to shared/arenaWorld.json so the Node server can do the same
// wall-checked hit detection as the client without needing Three.js.   node tools/export-arena.mjs [--check]
import { register } from 'node:module';
import fs from 'node:fs';
register('./loader.mjs', import.meta.url);
const ctx = new Proxy(function () {}, { get: () => ctx, apply: () => ctx, set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const { buildTestArena } = await import('../public/js/world/TestArena.js');
const { Scene } = await import('./three-stub.mjs');
const a = buildTestArena(new Scene());
const data = {
  boxes: a.world.boxes.map((b) => ({ min: b.min, max: b.max, tag: b.tag })),
  ramps: a.world.ramps,
  dmSpawns: a.dmSpawns,
  half: a.half,
};
const out = JSON.stringify(data);
const file = new URL('../shared/arenaWorld.json', import.meta.url);
if (process.argv.includes('--check')) {
  const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === out;
  console.log(same ? `arenaWorld.json is up to date (${data.boxes.length} boxes, ${data.ramps.length} ramps)` : 'FAIL arenaWorld.json is stale - run: node tools/export-arena.mjs');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(file, out);
console.log(`wrote shared/arenaWorld.json (${data.boxes.length} boxes, ${data.ramps.length} ramps, ${out.length} bytes)`);
