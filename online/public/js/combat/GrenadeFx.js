import * as THREE from 'three';
import { GRENADES } from '../../../shared/projectiles.js';

// Visuals for thrown grenades and what they do: the flying grenade, explosions, shockwave rings, smoke clouds,
// fire patches and the grappling-hook rope. (What they DO to players is decided by shared/projectiles.js.)

export class GrenadeFx {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
    this.lastList = [];
    this.flying = new Map();   // projectile id -> mesh
    this.live = [];            // effects: { mesh(es), age, life, update(fx, t) }
    this.rope = null;
  }

  /** Sync the flying grenades with a list [{id,k,x,y,z}] (from the local sim or the server). */
  syncProjectiles(list) {
    this.lastList = list;
    const ids = new Set(list.map((g) => g.id));
    for (const [id, m] of this.flying) if (!ids.has(id)) { this.group.remove(m); this.flying.delete(id); }
    for (const g of list) {
      let m = this.flying.get(g.id);
      if (!m) {
        m = g.k === 'bullet' ? new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4fd8 })) : new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: GRENADES[g.k]?.color ?? 0x888888, roughness: 0.5, metalness: 0.3, emissive: GRENADES[g.k]?.color ?? 0, emissiveIntensity: 0.25 }));
        this.group.add(m); this.flying.set(g.id, m);
      }
      m.position.set(g.x, g.y, g.z); m.userData.v = g.k === 'bullet' ? [g.vx || 0, g.vy || 0, g.vz || 0] : null;
    }
  }

  _add(e) { e.age = 0; this.live.push(e); return e; }
  _sphere(r, color, opacity, pos) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.position.set(pos[0], pos[1], pos[2]); this.group.add(m); return m;
  }

  /** A grenade went off: { kind, pos, radius, duration }. */
  boom({ kind, pos, radius, duration }) {
    const p = pos;
    if (kind === 'frag') {
      const core = this._sphere(1, 0xffb347, 0.95, [p[0], p[1] + 0.3, p[2]]), halo = this._sphere(1, 0xff5a1f, 0.5, [p[0], p[1] + 0.3, p[2]]);
      this._add({ meshes: [core, halo], life: 0.45, update: (e, t) => { core.scale.setScalar(0.4 + t * radius * 0.5); halo.scale.setScalar(0.6 + t * radius * 0.75); core.material.opacity = 0.95 * (1 - t); halo.material.opacity = 0.5 * (1 - t); } });
    } else if (kind === 'shockwave') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p[0], 0.08, p[2]); this.group.add(ring);
      const dome = this._sphere(1, 0x4cc9f0, 0.3, p);
      this._add({ meshes: [ring, dome], life: 0.55, update: (e, t) => { ring.scale.setScalar(0.5 + t * radius); dome.scale.setScalar(0.5 + t * radius * 0.6); ring.material.opacity = 0.9 * (1 - t); dome.material.opacity = 0.3 * (1 - t); } });
    } else if (kind === 'vortex') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0x9b5de5, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p[0], 0.08, p[2]); this.group.add(ring);
      const dome = this._sphere(1, 0xb388ff, 0.35, p);
      this._add({ meshes: [ring, dome], life: 0.7, update: (e, t) => { ring.scale.setScalar(Math.max(0.3, radius * (1 - t))); dome.scale.setScalar(Math.max(0.3, radius * 0.6 * (1 - t))); ring.material.opacity = 0.9 * (1 - t * 0.5); dome.material.opacity = 0.35 * (1 - t); } });
    } else if (kind === 'flash') {
      const f = this._sphere(1, 0xffffff, 1, p);
      this._add({ meshes: [f], life: 0.35, update: (e, t) => { f.scale.setScalar(0.5 + t * 2.5); f.material.opacity = 1 - t; } });
    } else if (kind === 'smoke') {
      const puffs = [];
      for (let i = 0; i < 9; i++) {            // a lumpy cloud: fixed offsets so it looks the same every time
        const a = i * 2.399, r = i === 0 ? 0 : radius * 0.5 * (0.35 + 0.65 * ((i * 37) % 10) / 10);
        puffs.push({ m: this._sphere(1, 0xaab0bb, 0.0, [p[0] + Math.cos(a) * r, p[1] + 0.9 + ((i * 53) % 7) * 0.22, p[2] + Math.sin(a) * r]), s: radius * (0.45 + ((i * 29) % 10) / 40) });
      }
      this._add({ meshes: puffs.map((q) => q.m), life: duration || 9, update: (e, t) => {
        const grow = Math.min(1, e.age / 0.9), fade = Math.min(1, (e.life - e.age) / 1.2);
        for (const q of puffs) { q.m.scale.setScalar(q.s * (0.3 + 0.7 * grow)); q.m.material.opacity = 0.88 * grow * fade; }
      } });
    } else if (kind === 'incendiary') {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.06, 28), new THREE.MeshBasicMaterial({ color: 0xff6a00, transparent: true, opacity: 0.55, depthWrite: false }));
      disc.position.set(p[0], p[1] + 0.04, p[2]); this.group.add(disc);
      const flames = [];
      for (let i = 0; i < 8; i++) {
        const a = i * 0.785, r = i % 2 ? radius * 0.65 : radius * 0.3;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0, 0.35, 1, 8), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffb000 : 0xff3a00, transparent: true, opacity: 0.8, depthWrite: false }));
        m.position.set(p[0] + Math.cos(a) * r, p[1] + 0.5, p[2] + Math.sin(a) * r); this.group.add(m); flames.push({ m, ph: i * 1.3 });
      }
      this._add({ meshes: [disc, ...flames.map((f) => f.m)], life: duration || 6, update: (e) => {
        const fade = Math.min(1, (e.life - e.age) / 0.8);
        disc.material.opacity = (0.45 + 0.15 * Math.sin(e.age * 9)) * fade;
        for (const f of flames) { const h = 0.7 + 0.5 * Math.sin(e.age * 11 + f.ph); f.m.scale.set(1, h * 1.4, 1); f.m.position.y = p[1] + h * 0.7; f.m.material.opacity = 0.8 * fade; }
      } });
    }
  }

  /** Grappling hook rope from `from` to `to` (world arrays); pass null to hide it. */
  setRope(from, to) {
    if (!from || !to) { if (this.rope) this.rope.visible = false; return; }
    if (!this.rope) {
      this.rope = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x4cc9f0 }));
      this.rope.frustumCulled = false; this.group.add(this.rope);
    }
    const a = new THREE.Vector3(from[0], from[1], from[2]), b = new THREE.Vector3(to[0], to[1], to[2]), d = b.clone().sub(a), len = d.length();
    if (len < 0.05) { this.rope.visible = false; return; }
    this.rope.visible = true;
    this.rope.position.copy(a).addScaledVector(d, 0.5);
    this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
    this.rope.scale.set(0.025, 0.025, len);
  }

  update(dt) {
    for (const m of this.flying.values()) { const v = m.userData.v; if (v) m.position.set(m.position.x + v[0] * dt, m.position.y + v[1] * dt, m.position.z + v[2] * dt); }   // bullets glide between snapshots
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i]; e.age += dt;
      if (e.age >= e.life) { for (const m of e.meshes) this.group.remove(m); this.live.splice(i, 1); continue; }
      e.update(e, e.age / e.life);
    }
  }

  clear() {
    this.syncProjectiles([]);
    for (const e of this.live) for (const m of e.meshes) this.group.remove(m);
    this.live.length = 0; this.setRope(null, null);
  }
}
