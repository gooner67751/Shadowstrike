// Loads the exported arena geometry (shared/arenaWorld.json) into a CollisionWorld for the server.
import fs from 'node:fs';
import { CollisionWorld } from '../public/js/world/Collision.js';

export function loadArena() {
  const data = JSON.parse(fs.readFileSync(new URL('../shared/arenaWorld.json', import.meta.url), 'utf8'));
  const world = new CollisionWorld();
  world.boxes = data.boxes;
  world.ramps = data.ramps;
  return { world, spawns: data.dmSpawns, half: data.half };
}
