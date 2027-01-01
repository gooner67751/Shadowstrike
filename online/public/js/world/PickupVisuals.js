import * as THREE from 'three';

// Ammo crates and armor pieces lying around the map (visuals only: the server decides who picks what up).
export class PickupVisuals {
  constructor(scene) { this.scene = scene; this.map = new Map(); this.group = new THREE.Group(); scene.add(this.group); }

  _make(type) {
    const g = new THREE.Group();
    const mat = (color, emissive = 0x000000, e = 0) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: e, roughness: 0.6, metalness: 0.2 });
    const add = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh); return mesh; };
    if (type === 'ammo') {
      add(new THREE.BoxGeometry(0.62, 0.38, 0.4), mat(0x4b5a2c), 0, 0.3, 0);               // olive crate
      add(new THREE.BoxGeometry(0.64, 0.1, 0.42), mat(0xffc533, 0xffa500, 0.6), 0, 0.3, 0);  // yellow band
      add(new THREE.BoxGeometry(0.2, 0.06, 0.2), mat(0x2b3320), 0, 0.52, 0);               // handle
    } else if (type === 'grenade') {
      add(new THREE.SphereGeometry(0.2, 14, 10), mat(0x5a7d3a, 0x76ff03, 0.45), 0, 0.42, 0);   // green grenade
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), mat(0x23272f), 0, 0.66, 0);
      add(new THREE.BoxGeometry(0.34, 0.04, 0.04), mat(0xc9d1de), 0.1, 0.74, 0);
    } else if (type === 'red' || type === 'blue') {
      const c = type === 'red' ? 0xff3b3b : 0x3b7bff;
      add(new THREE.BoxGeometry(0.44, 0.44, 0.44), mat(c, c, 0.6), 0, 0.45, 0);
    } else {
      add(new THREE.BoxGeometry(0.5, 0.58, 0.22), mat(0x27a8d8, 0x1ec8ff, 0.7), 0, 0.5, 0);   // vest
      add(new THREE.BoxGeometry(0.18, 0.12, 0.24), mat(0x1b7fa3, 0x1ec8ff, 0.4), -0.2, 0.84, 0);
      add(new THREE.BoxGeometry(0.18, 0.12, 0.24), mat(0x1b7fa3, 0x1ec8ff, 0.4), 0.2, 0.84, 0);
    }
    // faint light column so it can be spotted from afar
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 3, 12, 1, true), new THREE.MeshBasicMaterial({ color: type === 'red' ? 0xff3b3b : type === 'blue' ? 0x3b7bff : type === 'ammo' ? 0xffc533 : type === 'grenade' ? 0x76ff03 : 0x40d0ff, transparent: true, opacity: 0.16, depthWrite: false }));
    beam.position.y = 1.5; g.add(beam);
    return g;
  }

  /** Make the visuals match the server's list [{id,type,x,y,z}]. */
  sync(list) {
    const ids = new Set(list.map((p) => p.id));
    for (const [id, v] of this.map) if (!ids.has(id)) { this.group.remove(v.g); this.map.delete(id); }
    for (const p of list) {
      if (this.map.has(p.id)) continue;
      const g = this._make(p.type); g.position.set(p.x, p.y, p.z); this.group.add(g);
      this.map.set(p.id, { g, base: p.y, t: p.id * 0.7 });
    }
  }

  update(dt) {
    for (const v of this.map.values()) { v.t += dt; v.g.rotation.y += dt * 1.4; v.g.position.y = v.base + 0.18 + Math.sin(v.t * 2.2) * 0.07; }
  }

  clear() { this.sync([]); }
}
