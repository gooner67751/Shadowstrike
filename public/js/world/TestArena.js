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

/** Half the width of the playable square (metres). The whole map is ARENA_HALF * 2 across. */
export const ARENA_HALF = 18;

export function buildTestArena(scene) {
  const world = new CollisionWorld();
  const group = new THREE.Group();
  scene.add(group);

  scene.background = new THREE.Color(0x08060f);
  scene.fog = new THREE.Fog(0x08060f, 16, 60);

  // Lighting
  scene.add(new THREE.HemisphereLight(0x8f7fd6, 0x120e1e, 0.62));
  const sun = new THREE.DirectionalLight(0xcfc2ff, 1.15);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 130;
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
  function box(cx, by, cz, w, h, d, color = 0x3a4256) {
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

  // ===========================================================================
  // SHELL (a tiny 36 x 36 m arena)
  // ===========================================================================
  const H = ARENA_HALF;
  box(0, -1, 0, H * 2 + 3, 1, H * 2 + 3, 0x1c2230);               // floor: top surface is y = 0
  const WALL = 0x2a3142;
  box(0, 0, -H - 0.5, H * 2 + 2, 14, 1, WALL);
  box(0, 0, H + 0.5, H * 2 + 2, 14, 1, WALL);
  box(-H - 0.5, 0, 0, 1, 14, H * 2, WALL);
  box(H + 0.5, 0, 0, 1, 14, H * 2, WALL);

  // ===========================================================================
  // A few BIG obstacles around a central tower. Every one of them can be climbed (ramps or 1 m steps).
  // ===========================================================================
  // Central tower: ramps up to a top deck from the west and the east
  box(0, 0, 0, 6, 6.4, 6, 0x3b4660);
  box(0, 6.4, 0, 2, 1.2, 2, 0x4a5878);            // jumpable block on the deck
  ramp(-16.5, 0, '+x', 13.5, 3.5, 0, 6.4);            // west ramp
  ramp(16.5, 0, '-x', 13.5, 3.5, 0, 6.4);             // east ramp
  strip(0, 6.3, -3.05, 6, 0.08, 0.06);
  strip(0, 6.3, 3.05, 6, 0.08, 0.06);

  // Buildings: big ones are a ramp up to a flat roof, small ones are stepped (1 m tiers, jumpable)
  const palette = [0x394058, 0x4a3f63, 0x2f4a4e, 0x5a4036, 0x3a4a68, 0x4f4f66, 0x40384f];
  function building(x0, x1, z0, z1, i, color) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (Math.min(w, d) >= 8 && Math.max(w, d) >= 14) {
      const h = [3, 3.4, 2.6][i % 3], L = Math.round(h * 3.4);          // ~17 degree ramp
      const alongX = w >= d, flip = i % 2 === 1, long = alongX ? w : d, roofLen = long - L;
      if (alongX) {
        ramp(flip ? x1 : x0, cz, flip ? '-x' : '+x', L, d, 0, h);
        box(flip ? x0 + roofLen / 2 : x1 - roofLen / 2, 0, cz, roofLen, h, d, color);
      } else {
        ramp(cx, flip ? z1 : z0, flip ? '-z' : '+z', L, w, 0, h);
        box(cx, 0, flip ? z0 + roofLen / 2 : z1 - roofLen / 2, w, h, roofLen, color);
      }
      return;
    }
    const tiers = Math.max(1, Math.min(4, Math.floor((Math.min(w, d) - 1) / 2)));      // 1.2 m risers, each tier 2 m narrower
    for (let t = 0; t < tiers; t++) box(cx, t * 1.2, cz, w - t * 2, 1.2, d - t * 2, color);
  }
  [[-15, -6, -15, -6], [6, 15, -15, -6], [-15, -6, 6, 15], [6, 15, 6, 15]]      // one in each corner
    .forEach(([x0, x1, z0, z1], i) => building(x0, x1, z0, z1, i, palette[i % palette.length]));

  // Cover in the north lane (jumpable): a container stack
  const cc = [0xb4462f, 0x2f6fb4, 0x3f8f5a];
  box(0, 0, -10.5, 8, 1.2, 3, cc[0]); box(0, 1.2, -10.5, 6, 1.2, 3, cc[1]); box(0, 2.4, -10.5, 4, 1.2, 3, cc[2]);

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

  return {
    world,
    half: H,
    // Training dummies (sandbox). Standing at spawnPoints[0] and looking north gives targets at ~10, 8 and 3-5 m, plus one on the tower.
    dummies: [
      { x: 0, z: 6 }, { x: 4, z: 8 }, { x: -2, z: 10, path: { axis: 'x', range: 2, speed: 2.2 } },
      { x: 1.5, y: 6.4, z: -2 },                  // on top of the central tower
      { x: 0, z: 13, path: { axis: 'x', range: 3, speed: 3.5 } },
    ],
    dmSpawns,
    spawnPoints: [
      { x: 0, y: 0.1, z: 16, yaw: 0 },
      { x: 0, y: 0.1, z: 12, yaw: 0 },
      { x: -10, y: 0.1, z: 0, yaw: -Math.PI * 0.75 },
      { x: 10, y: 0.1, z: 0, yaw: Math.PI * 0.75 },
    ],
  };
}
