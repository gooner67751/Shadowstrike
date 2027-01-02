import { scaleMap } from './Collision.js';
import * as THREE from 'three';
import { CollisionWorld } from './Collision.js';
import { buildSky } from './Sky.js';
import { patternTexture, TILE, SURFACE } from './Textures.js';

// Test arena. Visual meshes and colliders come from the SAME definitions, so what you
// see is exactly what you collide with.
//
// RULE for adding geometry: never let two boxes share a flat face that overlaps (same
// plane, same direction) - the GPU can't decide which one to draw and it flickers
// ("z-fighting"). Butt boxes against each other (touching) instead of overlapping them.
// tools/check-arena.mjs (run `npm run check`) detects this automatically.

/** Half the width of the playable square (metres). The whole map is ARENA_HALF * 2 across. */
export const ARENA_HALF = 27;
export const MAP_NAMES = ['TOWER', 'BRIDGE'];

export function buildTestArena(scene) {
  const world = new CollisionWorld();
  let group;   // the map being built

  scene.background = new THREE.Color(0x08060f);
  scene.fog = new THREE.Fog(0x08060f, 16, 60);

  // Lighting
  scene.add(new THREE.HemisphereLight(0x8f7fd6, 0x120e1e, 0.78));
  const sun = new THREE.DirectionalLight(0xcfc2ff, 1.15);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 150;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  /** Box with center x/z, base y, size w/h/d. `kind` picks the surface pattern (see Textures.js); the colour tints it. */
  function box(cx, by, cz, w, h, d, color = 0x3a4256, kind = 'metal') {
    const geo = new THREE.BoxGeometry(w, h, d);
    // Scale UVs so the pattern repeats once per TILE[kind] metres regardless of the box size.
    const uv = geo.attributes.uv, tile = TILE[kind] || 3;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
      }
    }
    const sf = SURFACE[kind] || SURFACE.metal;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: patternTexture(kind), color, roughness: sf.rough, metalness: sf.metal }));
    m.position.set(cx, by + h / 2, cz);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    world.addBoxCentered(cx, by, cz, w, h, d);
    return m;
  }

  /** Smooth ramp: wedge mesh + sloped collider. Low end at (lowX, lowZ), rising toward `dir`. */
  function ramp(lowX, lowZ, dir, length, width, y0, rise, color = 0xd9b64e) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(length, 0); shape.lineTo(length, rise); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: patternTexture('hazard', 1 / TILE.hazard), color, roughness: 0.7, metalness: 0.2 }));
    m.rotation.y = { '+x': 0, '-x': Math.PI, '+z': -Math.PI / 2, '-z': Math.PI / 2 }[dir];
    m.position.set(lowX, y0, lowZ);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    // Bright edge lines, nudged slightly outward so they never z-fight with the ramp faces.
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xa06bff }));
    edge.rotation.copy(m.rotation); edge.position.copy(m.position);
    edge.scale.set(1.003, 1.003, 1.003);
    group.add(edge);
    world.addRamp(lowX, lowZ, dir, length, width, y0, rise);
  }

  /** Round object (barrel, silo). Collider is a square slightly narrower than the diameter. */
  function cyl(cx, by, cz, r, h, color = 0x8a9099, metal = 0.5) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 28),
      new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: metal })
    );
    m.position.set(cx, by + h / 2, cz);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    const side = r * 2 * 0.78;
    world.addBoxCentered(cx, by, cz, side, h, side);
  }

  /** Glowing accent strip (visual only, no collision). Keep it off any existing face plane. */
  const glow = new THREE.MeshBasicMaterial({ color: 0xa06bff });
  function strip(x, y, z, w, h, d) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glow);
    m.position.set(x, y, z);
    group.add(m);
  }

  function buildMap(id) {
    group = new THREE.Group(); scene.add(group);
    world.boxes = []; world.ramps = [];
  // ===========================================================================
  // SHELL (a 54 x 54 m arena)
  // ===========================================================================
  const H = ARENA_HALF;
  box(0, -1, 0, H * 2 + 3, 1, H * 2 + 3, 0x4a5878, 'floor');               // floor: top surface is y = 0
  const WALL = 0x4a5470;
  box(0, 0, -H - 0.5, H * 2 + 2, 14, 1, WALL, 'wall');
  box(0, 0, H + 0.5, H * 2 + 2, 14, 1, WALL, 'wall');
  box(-H - 0.5, 0, 0, 1, 14, H * 2, WALL, 'wall');
  box(H + 0.5, 0, 0, 1, 14, H * 2, WALL, 'wall');
  // Tall thin slab on top of the middle of every wall: one third of the wall's length, 14 m taller
  const TL = (H * 2 + 2) / 3, TW = 0x5a6488;
  box(0, 14, -H - 0.5, TL, 14, 1, TW, 'wall');
  box(0, 14, H + 0.5, TL, 14, 1, TW, 'wall');
  box(-H - 0.5, 14, 0, 1, 14, TL, TW, 'wall');
  box(H + 0.5, 14, 0, 1, 14, TL, TW, 'wall');

  // Glowing light strips along the inside of the walls (visual only), nudged off the wall face so they never z-fight
  for (const y of [0.35, 13.4]) {
    strip(0, y, -H + 0.04, H * 2, 0.14, 0.08); strip(0, y, H - 0.04, H * 2, 0.14, 0.08);
    strip(-H + 0.04, y, 0, 0.08, 0.14, H * 2 - 0.3); strip(H - 0.04, y, 0, 0.08, 0.14, H * 2 - 0.3);
  }

  // ---- SKYBRIDGE: two raised platforms joined by a bridge you can fight on or under ----
  function skybridge() {
    for (const side of [-1, 1]) {
      box(side * 16, 0, 0, 9, 3.6, 11, 0x5f9a96, 'brick');                      // platform
      ramp(side * 16, 11.5, '-z', 6, 5, 0, 3.6); ramp(side * 16, -11.5, '+z', 6, 5, 0, 3.6);
      box(side * 17, 3.6, 0, 2, 1.2, 3, 0x8a7cc8, 'plate');                      // cover on the platform
      box(0, 0, side * 16, 12, 1.2, 4, 0xe0623f, 'container'); box(0, 1.2, side * 16, 5, 1.2, 4, 0x3f8fe0, 'container');
      for (const x of [-7, 7]) box(x, 0, side * 9, 2, 3, 2, 0x6a7aa8, 'metal');   // pillars
      for (const x of [-20, 20]) { box(x, 0, side * 19, 4, 1.2, 4, 0xa08a58, 'container'); box(x, 1.2, side * 19, 2, 1.2, 2, 0x4fc080, 'container'); }
    }
    // THE BRIDGE: a wide orange deck with rails, four tall towers, overhead beams and glowing edges
    box(0, 3.2, 0, 23, 0.4, 8, 0xe07a3f, 'metal');
    for (const z of [-3.85, 3.85]) box(0, 3.6, z, 23, 0.7, 0.3, 0xffb257, 'plate');      // jumpable side rails
    for (const x of [-6, 6]) {
      for (const z of [-4.6, 4.6]) box(x, 0, z, 1, 10, 1.2, 0xd9553a, 'metal');          // towers
      box(x, 10, 0, 1, 0.8, 10.4, 0xd9553a, 'metal');                                    // crossbeam
      strip(x, 9.95, 0, 0.3, 0.08, 7.9);
    }
    for (const z of [-4.04, 4.04]) strip(0, 3.4, z, 10.8, 0.14, 0.06);
    for (const z of [-3.85, 3.85]) strip(0, 4.36, z, 22.8, 0.08, 0.12);
    for (const z of [-4.6, 4.6]) strip(0, 8.6, z, 10.8, 0.12, 0.12);                     // cables between the towers
  }

  if (id === 1) skybridge(); else {
  // ===========================================================================
  // BIG obstacles around a central tower. Every one of them can be climbed (ramps or 1.2 m steps).
  // ===========================================================================
  // Central tower (9 x 9, 6.4 m): a steep 45-degree ramp from the west, a long gentle one from the east
  box(0, 0, 0, 9, 6.4, 9, 0x6a7aa8, 'metal');
  box(0, 6.4, 0, 3, 1.2, 3, 0x8a7cc8, 'plate');            // jumpable block on the deck
  ramp(-10.9, 0, '+x', 6.4, 5, 0, 6.4);           // west ramp: 45 degrees
  ramp(18, 0, '-x', 13.5, 5, 0, 6.4);             // east ramp: ~25 degrees
  strip(0, 6.3, -4.55, 9, 0.08, 0.06);
  strip(0, 6.3, 4.55, 9, 0.08, 0.06);

  // Corner buildings (13.5 x 13.5): all four are ONE big 45-degree ramp up to a flat roof, with the tall side facing the middle of the map
  const palette = [0x8a6a9a, 0x9a6f6a, 0x5f9a96, 0xa08a58, 0x6a82b4, 0x7a7a9a, 0x80689a];
  function building(x0, x1, z0, z1, i, color) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (true) {                                        // big ramp: rise = run (45 degrees), then the roof
      const h = 5.4, L = h, alongX = i === 3, flip = i === 3 || i === 2;
      const long = alongX ? w : d, roofLen = long - L;
      if (alongX) {
        ramp(flip ? x1 : x0, cz, flip ? '-x' : '+x', L, d, 0, h);
        box(flip ? x0 + roofLen / 2 : x1 - roofLen / 2, 0, cz, roofLen, h, d, color, 'brick');
      } else {
        ramp(cx, flip ? z1 : z0, flip ? '-z' : '+z', L, w, 0, h);
        box(cx, 0, flip ? z0 + roofLen / 2 : z1 - roofLen / 2, w, h, roofLen, color, 'brick');
      }
      return;
    }
    const tiers = 4;                                          // 1.2 m risers, each tier 3 m narrower
    for (let t = 0; t < tiers; t++) box(cx, t * 1.2, cz, w - t * 3, 1.2, d - t * 3, color);
  }
  [[-22.5, -9, -22.5, -9], [9, 22.5, -22.5, -9], [-22.5, -9, 9, 22.5], [9, 22.5, 9, 22.5]]      // one in each corner
    .forEach(([x0, x1, z0, z1], i) => building(x0, x1, z0, z1, i, palette[i % palette.length]));

  // Cover in the lanes (all jumpable): container stacks and crate piles
  const cc = [0xe0623f, 0x3f8fe0, 0x4fc080];
  function stack(x, z, w, d, rot) {
    const a = rot ? d : w, b = rot ? w : d;
    box(x, 0, z, a, 1.2, b, cc[0], 'container'); box(x, 1.2, z, rot ? a : a - 3, 1.2, rot ? b - 3 : b, cc[1], 'container'); box(x, 2.4, z, rot ? a : a - 6, 1.2, rot ? b - 6 : b, cc[2], 'container');
  }
  stack(0, -16, 12, 4.5, false);
  stack(-18, 0, 12, 4.5, true);
  box(23, 0, 0, 4, 1.2, 4, cc[1], 'container'); box(23, 1.2, 0, 2, 1.2, 2, cc[2], 'container');

  }

  // ---- spawn points: spread over open ground (deterministic: farthest-point sampling), facing the middle ----
  const open = [];
  for (let z = -H + 1.5; z <= H - 1.4; z += 1) for (let x = -H + 1.5; x <= H - 1.4; x += 1) {
    const onRamp = [-1.4, 0, 1.4].some((a) => [-1.4, 0, 1.4].some((b) => world.rampHeightAt(x + a, z + b) > 0.001));   // never on or under a ramp
    if (!onRamp && !world.overlaps([x, 0.05, z], 0.9, 1.9)) open.push([x, z]);
  }
  const picked = [open.reduce((a, b) => (b[0] + b[1] < a[0] + a[1] ? b : a))];
  while (picked.length < 12) {
    let best = null, bd = -1;
    for (const c of open) { const d = Math.min(...picked.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))); if (d > bd) { bd = d; best = c; } }
    picked.push(best);
  }
  const dmSpawns = picked.map(([x, z]) => ({ x, y: 0.1, z, yaw: Math.atan2(x, z) }));

    return { group, boxes: world.boxes, ramps: world.ramps, dmSpawns };
  }

  const maps = [buildMap(0), buildMap(1)];
  const dmSpawns = [];
  /** Swap which map is shown and collided with. The same world and spawn list objects stay in use. */
  function setMap(id, scale = 1) {
    const base = maps[id] || maps[0], m = scaleMap(base, scale);
    for (const other of maps) other.group.scale?.set(scale, 1, scale);
    world.boxes = m.boxes; world.ramps = m.ramps; dmSpawns.splice(0, dmSpawns.length, ...m.dmSpawns);
    for (const other of maps) other.group.visible = other === base;
    api.mapId = maps.indexOf(base);
  }

  const sky = buildSky(scene);

  const api = {
    maps, setMap, mapId: 0,
    world,
    sky,
    half: ARENA_HALF,
    // Training dummies (sandbox). Standing at spawnPoints[0] and looking north gives targets at ~10, 8 and 3-5 m, plus one on the tower.
    dummies: [
      { x: 0, z: 6 }, { x: 4, z: 9 }, { x: -3, z: 12, path: { axis: 'x', range: 2, speed: 2.2 } },
      { x: 2.5, y: 6.4, z: -3 },                  // on top of the central tower
      { x: 0, z: 14, path: { axis: 'x', range: 3, speed: 3.5 } },
    ],
    dmSpawns,
    spawnPoints: [
      { x: 0, y: 0.1, z: 16, yaw: 0 },
      { x: 0, y: 0.1, z: 12, yaw: 0 },
      { x: -14, y: 0.1, z: 8, yaw: -Math.PI * 0.75 },
      { x: 14, y: 0.1, z: 8, yaw: Math.PI * 0.75 },
    ],
  };
  setMap(0);
  return api;
}
