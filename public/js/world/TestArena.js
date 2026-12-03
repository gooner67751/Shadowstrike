import * as THREE from 'three';
import { CollisionWorld } from './Collision.js';

// Test arena. Visual meshes and colliders come from the SAME definitions, so what you
// see is exactly what you collide with.
//
// RULE for adding geometry: never let two boxes share a flat face that overlaps (same
// plane, same direction) - the GPU can't decide which one to draw and it flickers
// ("z-fighting"). Butt boxes against each other (touching) instead of overlapping them.
// tools/check-arena.mjs (run `npm run check`) detects this automatically.

function gridTexture(base, line, size = 256, cells = 4) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  g.strokeStyle = line; g.lineWidth = 3;
  const step = size / cells;
  for (let i = 0; i <= cells; i++) {
    g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, size); g.stroke();
    g.beginPath(); g.moveTo(0, i * step); g.lineTo(size, i * step); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildTestArena(scene) {
  const world = new CollisionWorld();
  const group = new THREE.Group();
  scene.add(group);

  scene.background = new THREE.Color(0x08060f);
  scene.fog = new THREE.Fog(0x08060f, 28, 110);

  // Lighting
  scene.add(new THREE.HemisphereLight(0x8f7fd6, 0x120e1e, 0.62));
  const sun = new THREE.DirectionalLight(0xcfc2ff, 1.15);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  const textures = new Map();
  function texFor(color) {
    if (!textures.has(color)) {
      const base = new THREE.Color(color);
      const lighter = base.clone().lerp(new THREE.Color(0xffffff), 0.18);
      textures.set(color, gridTexture('#' + base.getHexString(), '#' + lighter.getHexString()));
    }
    return textures.get(color);
  }

  /** Box with center x/z, base y, size w/h/d. Adds mesh + collider. */
  let cityDone = false; const cityRects = [];
  const inCity = (x0, x1, z0, z1) => cityDone && cityRects.some(([a0, a1, b0, b1]) => x0 < a1 + 0.8 && x1 > a0 - 0.8 && z0 < b1 + 0.8 && z1 > b0 - 0.8);
  function box(cx, by, cz, w, h, d, color = 0x3a4256) {
    if (inCity(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2)) return null;
    const geo = new THREE.BoxGeometry(w, h, d);
    // Scale UVs so grid cells are ~2m regardless of box size.
    const uv = geo.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        uv.setXY(i, uv.getX(i) * dims[f][0] / 2, uv.getY(i) * dims[f][1] / 2);
      }
    }
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texFor(color), roughness: 0.85, metalness: 0.05 }));
    m.position.set(cx, by + h / 2, cz);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    world.addBoxCentered(cx, by, cz, w, h, d);
    return m;
  }

  /** Smooth ramp: wedge mesh + sloped collider. Low end at (lowX, lowZ), rising toward `dir`. */
  function ramp(lowX, lowZ, dir, length, width, y0, rise, color = 0x55627f) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(length, 0); shape.lineTo(length, rise); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05 }));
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
    if (inCity(cx - r, cx + r, cz - r, cz + r)) return;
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
    if (inCity(x - w / 2, x + w / 2, z - d / 2, z + d / 2)) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glow);
    m.position.set(x, y, z);
    group.add(m);
  }

  // ===========================================================================
  // SHELL
  // ===========================================================================
  // Floor: thick slab whose top surface is y = 0.
  box(0, -1, 0, 122, 1, 122, 0x1c2230);

  // Perimeter walls (E/W walls are shortened so the corners don't overlap the N/S walls)
  const WALL = 0x2a3142;
  box(0, 0, -60, 121, 8, 1, WALL);
  box(0, 0, 60, 121, 8, 1, WALL);
  box(-60, 0, 0, 1, 8, 119, WALL);
  box(60, 0, 0, 1, 8, 119, WALL);

  // ===========================================================================
  // CENTRAL TOWER: three ramps up to a top deck
  // ===========================================================================
  box(0, 0, 0, 14, 3.4, 14, 0x3b4660);
  box(0, 3.4, 0, 4.5, 1.2, 4.5, 0x4a5878);        // jumpable block on the deck
  ramp(0, 22, '-z', 15, 4.5, 0, 3.4);             // south ramp
  ramp(22, 0, '-x', 15, 4.5, 0, 3.4);             // east ramp
  ramp(-22, 0, '+x', 15, 4.5, 0, 3.4);            // west ramp
  strip(0, 3.3, -7.05, 14, 0.08, 0.06);
  strip(0, 3.3, 7.05, 14, 0.08, 0.06);

  // ===========================================================================
  // CATWALK (reached by a long ramp)
  // ===========================================================================
  box(38, 4, -24, 16, 0.5, 5, 0x394058);
  for (const [lx, lz] of [[31, -26], [45, -26], [31, -22], [45, -22]]) box(lx, 0, lz, 0.6, 4, 0.6, 0x2a3142);
  ramp(14, -24, '+x', 16, 5, 0, 4.5);

  // ===========================================================================
  // OVERPASS: walk over it or under it
  // ===========================================================================
  box(-8, 3, -28, 12, 0.5, 5, 0x394058);
  ramp(-26, -28, '+x', 12, 5, 0, 3.5);
  ramp(10, -28, '-x', 12, 5, 0, 3.5);

  // Sniper tower: deck + parapet (back and sides, open at the ramp end) + own ramp
  box(30, 4, 36, 7, 0.5, 7, 0x394058);
  for (const [lx, lz] of [[27, 33.2], [33, 33.2], [27, 38.8], [33, 38.8]]) box(lx, 0, lz, 0.9, 4, 0.9, 0x2a3142);
  box(30, 4.5, 32.75, 7, 1.1, 0.5, 0x55627f);        // back parapet (full width)
  box(26.75, 4.5, 36.25, 0.5, 1.1, 6.5, 0x55627f);   // side parapets stop short of the back one
  box(33.25, 4.5, 36.25, 0.5, 1.1, 6.5, 0x55627f);
  ramp(30, 52, '-z', 12.5, 3.6, 0, 4.5);

  // Bunker (10x10): door in the north wall, shoot-through window in the south wall.
  // Walls are laid out edge to edge so none of them overlap.
  const BK = 0x6b7280;
  box(8.8, 0, 39.25, 3.6, 1.1, 0.5, BK);      // north wall, left of door (door is x 10.6..13.4)
  box(15.2, 0, 39.25, 3.6, 1.1, 0.5, BK);     // north wall, right of door
  box(7.25, 0, 44, 0.5, 1.1, 9, BK);          // west wall
  box(16.75, 0, 44, 0.5, 1.1, 9, BK);         // east wall
  box(12, 0, 48.75, 9, 1.0, 0.5, BK);         // south wall: sill
  box(12, 0, 46, 2.2, 1.0, 1.2, 0x6b5a3e);    // crate inside

  // ===========================================================================
  // CITY BLOCKS: big solid buildings fill most of the leftover floor, leaving lanes ~4 m wide between everything.
  // Placed by a deterministic scan (no randomness) that avoids every existing obstacle, spawn point and dummy.
  // ===========================================================================
  const keepClear = [   // [x, z, radius]: spawns, dummies and the lane in front of the sandbox start
    ...[[-50, -50], [0, -56], [50, -50], [-54, 0], [54, -2], [-50, 50], [50, 50], [0, 40], [-30, -30], [30, -30], [-8, 13], [30, 9],
      [0, 57], [0, 28], [-40, -40], [40, 40], [0, 47], [3, 37], [-2, 27], [0, 3], [6, 52]].map(([x, z]) => [x, z, 3]),
  ];
  const placed = [];                   // existing + new footprints [x0, x1, z0, z1]
  for (const b of world.boxes) if (b.max[1] > 0.01 && b.max[0] - b.min[0] < 100 && b.max[2] - b.min[2] < 100) placed.push([b.min[0], b.max[0], b.min[2], b.max[2], 2.0]);
  for (const r of world.ramps) placed.push((r.axis === 0 ? [r.aMin, r.aMax, r.cMin, r.cMax] : [r.cMin, r.cMax, r.aMin, r.aMax]).concat(3));
  const LANE = 2.8, EDGE = 56;
  const sizes = [[34, 22], [22, 34], [28, 28], [40, 16], [16, 40], [24, 18], [18, 24], [16, 16], [12, 12], [10, 8], [8, 8], [6, 6]];   // biggest first: big buildings claim space, smaller ones fill what is left
  const heights = [7, 9, 6, 8, 6.5, 9, 5.5];
  const palette = [0x394058, 0x4a3f63, 0x2f4a4e, 0x5a4036, 0x3a4a68, 0x4f4f66, 0x40384f];
  // Every building can be climbed. Big ones are a ramp up to a flat roof; small ones are stepped (1 m steps, jumpable).
  function building(x0, x1, z0, z1, i, color) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (Math.min(w, d) >= 9 && Math.max(w, d) >= 15) {
      const h = [3, 3.4, 2.6][i % 3], L = Math.round(h * 3.4);          // ~17 degree ramp
      const alongX = w >= d, flip = i % 2 === 1, long = alongX ? w : d, roofLen = long - L;
      if (alongX) {
        const rx = flip ? x1 : x0;                                      // ramp's low end
        ramp(rx, cz, flip ? '-x' : '+x', L, d, 0, h);
        box(flip ? x0 + roofLen / 2 : x1 - roofLen / 2, 0, cz, roofLen, h, d, color);
      } else {
        const rz = flip ? z1 : z0;
        ramp(cx, rz, flip ? '-z' : '+z', L, w, 0, h);
        box(cx, 0, flip ? z0 + roofLen / 2 : z1 - roofLen / 2, w, h, roofLen, color);
      }
      return;
    }
    const tiers = Math.max(1, Math.min(3, Math.floor((Math.min(w, d) - 2) / 4) + 1));
    for (let t = 0; t < tiers; t++) box(cx, t * 1.0, cz, w - t * 4, 1.0, d - t * 4, color);   // stepped: each tier 1 m higher
  }

  let n = 0;
  for (let z = -EDGE; z <= EDGE; z += 1) {
    for (let x = -EDGE; x <= EDGE; x += 1) {
      for (let k = 0; k < sizes.length; k++) {
        const [w, d] = sizes[k];
        const x0 = x, x1 = x + w, z0 = z, z1 = z + d;
        if (x1 > EDGE || z1 > EDGE) continue;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        if (keepClear.some(([kx, kz, kr]) => kx > x0 - kr && kx < x1 + kr && kz > z0 - kr && kz < z1 + kr)) continue;
        if (placed.some(([a0, a1, b0, b1, m]) => x0 < a1 + m && x1 > a0 - m && z0 < b1 + m && z1 > b0 - m)) continue;
        building(x0, x1, z0, z1, n, palette[n % palette.length]);
        placed.push([x0, x1, z0, z1, LANE]); cityRects.push([x0, x1, z0, z1]);
        n++;
        break;
      }
    }
  }


  // ===========================================================================
  // CLUTTER: containers, crates, barrels, walls... only where a building did not already take the space
  // ===========================================================================
  cityDone = true;
  // ===========================================================================
  // SHIPPING CONTAINERS
  // ===========================================================================
  const cc = [0xb4462f, 0x2f6fb4, 0x3f8f5a, 0xc99a2e];
  // West stack: two side by side, one bridging them on top
  box(-24, 0, -16, 14, 1.1, 3, cc[0]);
  box(-24, 0, -11.5, 14, 1.1, 3, cc[1]);
  box(-24, 1.1, -13.75, 14, 1.1, 3, cc[2]);
  // East pair
  box(25, 0, 18, 3, 1.1, 14, cc[3]);
  box(29.5, 0, 18, 3, 1.1, 14, cc[0]);
  // Lone container
  box(34, 0, -10, 14, 1.1, 3, cc[1]);

  // ===========================================================================
  // LONG LANES
  // ===========================================================================
  // Narrow passage (two long walls, 2.5 m apart)
  box(-33, 0, 30, 1, 1.1, 20, 0x2f3648);
  box(-29.5, 0, 30, 1, 1.1, 20, 0x2f3648);

  // Low jumpable walls
  box(-16, 0, -8, 0.8, 1.1, 9, 0x4a4f5e);
  box(44, 0, 8, 0.8, 1.1, 12, 0x4a4f5e);

  // ===========================================================================
  // CRATES (short = jumpable, tall = blockers)
  // ===========================================================================
  const crates = [[-10, 10], [10, -12], [-14, 16], [17, 8], [-6, -24], [30, -17], [-36, -4], [8, 26]];
  for (const [x, z] of crates) {
    box(x, 0, z, 2.8, 1.1, 2.8, 0x6b5a3e);
    box(x + 3.6, 0, z, 2, 1.1, 2, 0x7a6644);
  }

  // ===========================================================================
  // CHAIN-JUMP PLATFORMS: each is 0.9 m higher than the last (jump height is ~1.3 m)
  // ===========================================================================
  for (let i = 0; i < 4; i++) box(-50, 0, 46 - i * 4.2, 3, 0.9 * (i + 1), 3, 0x7c5fb4);

  // ===========================================================================
  // VARIETY SET
  // ===========================================================================

  // Colonnade: slim pillars with glowing caps (weave between them)
  for (const x of [-32, -23, -14, -5, 4]) {
    box(x, 0, -52, 1.5, 1.1, 1.5, 0x8d96aa);
    strip(x, 1.15, -52, 1.7, 0.1, 1.7);
  }

  // Gateway arch: the lintel sits BETWEEN the pillars (touching, not overlapping)
  box(-12, 0, -40, 1.6, 1.1, 1.6, 0x7a8499);
  box(-4, 0, -40, 1.6, 1.1, 1.6, 0x7a8499);
  box(-8, 0, -40, 6.4, 1.1, 1.6, 0x5d667c);

  // Crawl tunnel: roof too low to stand under, so crouch (Ctrl / C) to get through
  box(-44, 1.3, 14, 4.8, 0.7, 11, 0x5a5f6e);
  box(-46.2, 0, 14, 0.4, 1.3, 11, 0x4a4f5e);
  box(-41.8, 0, 14, 0.4, 1.3, 11, 0x4a4f5e);

  // Terraced mound: walkable hill of 0.25 m terraces
  // (each terrace is a separate 0.25 m slab stacked on the one below: touching, not overlapping)
  for (let i = 0; i < 5; i++) box(-46, 0.25 * i, -22, 18 - i * 3.6, 0.25, 18 - i * 3.6, 0x4d6b57);

  // Barrel clusters
  for (const [x, z] of [[13, 14], [14.5, 14.4], [13.6, 15.8], [-24, 24], [-25.5, 24.5], [-24.5, 25.9], [-23, 25.4]]) {
    cyl(x, 0, z, 0.6, 1.2, 0xc2410c, 0.25);
  }

  // Sandbag emplacement: a "C" of jump-over cover (wings touch the back, don't overlap it)
  box(-8, 0, 42, 8, 1.0, 1.1, 0xb8a77a);
  box(-12, 0, 39.475, 1.1, 1.0, 3.95, 0xb8a77a);
  box(-4, 0, 39.475, 1.1, 1.0, 3.95, 0xb8a77a);

  // Silos
  cyl(47, 0, -44, 2.8, 1.1, 0x9aa4b2, 0.7);
  cyl(40, 0, -51, 2.8, 1.1, 0x9aa4b2, 0.7);
  cyl(47, 1.1, -44, 1.5, 1.0, 0xa06bff, 0.1);

  // Chicane: staggered walls that force zig-zagging
  box(50, 0, -12, 8, 1.1, 1, 0x3c4458);
  box(55, 0, -6, 8, 1.1, 1, 0x3c4458);
  box(50, 0, 0, 8, 1.1, 1, 0x3c4458);

  // Window wall: posts with a sill and lintel, a gap to shoot (or jump) through
  box(19.5, 0, -9, 1, 1.1, 0.8, 0x59627a);
  box(25.5, 0, -9, 1, 1.1, 0.8, 0x59627a);
  box(22.5, 0, -9, 5, 1.0, 0.8, 0x59627a);          // sill

  // L-shaped wall
  box(-20, 0, 50, 8, 1.1, 1, 0x3c4458);
  box(-23.5, 0, 46.75, 1, 1.1, 5.5, 0x3c4458);

  // Jersey barriers (low, jumpable)
  box(-3, 0, -14, 4.4, 1.1, 1.1, 0x8a8f9c);
  box(3, 0, -16, 1.1, 1.1, 4.4, 0x8a8f9c);
  box(15, 0, 31, 1.1, 1.1, 4.4, 0x8a8f9c);


  return {
    world,
    // Training dummies for testing weapons (M6 turns this into the full Sandbox range).
    // Standing at the first spawn point and looking down the lane gives targets at ~10, 20, 30 and 55 m.
    dummies: [
      { x: 0, z: 47 }, { x: 3, z: 37 }, { x: -2, z: 27, path: { axis: 'x', range: 3, speed: 2.2 } },
      { x: 0, y: 3.4, z: 3 },                     // on top of the central tower (~54 m)
      { x: 6, z: 52, path: { axis: 'x', range: 4, speed: 3.5 } },
    ],
    // Deathmatch spawn points: a ring around the arena plus a few inner spots, all on clear flat ground, facing the middle.
    dmSpawns: [[-50, -50], [0, -56], [50, -50], [-54, 0], [54, -2], [-50, 50], [50, 50], [0, 40], [-30, -30], [30, -30], [-8, 13], [30, 9]]
      .map(([x, z]) => ({ x, y: 0.1, z, yaw: Math.atan2(x, z) })),
    spawnPoints: [
      { x: 0, y: 0.1, z: 57, yaw: 0 },
      { x: 0, y: 0.1, z: 28, yaw: 0 },
      { x: -40, y: 0.1, z: -40, yaw: -Math.PI * 0.75 },
      { x: 40, y: 0.1, z: 40, yaw: Math.PI * 0.75 },
    ],
  };
}
