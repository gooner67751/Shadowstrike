import * as THREE from 'three';

// Visual effects for combat. Everything is pooled (no per-shot allocations of meshes/materials),
// so full-auto fire stays cheap.

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);

function radialTexture(inner, outer, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner); grad.addColorStop(1, outer);
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._initTracers(48);
    this._initParticles(320);
    this._initDecals(48);
    this._initNumbers(24);
  }

  // ------------------------------------------------------------------ tracers
  _initTracers(n) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.tracers = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false;
      this.group.add(m);
      this.tracers.push({ mesh: m, active: false, start: new THREE.Vector3(), dir: new THREE.Vector3(), total: 0, travelled: 0, len: 5, speed: 300 });
    }
    this._tracerIdx = 0;
  }

  /** Bullet streak from `from` to `to` (world coordinates, arrays or Vector3). */
  tracer(from, to, { color = 0xffe9a8, width = 0.012, speed = 320, len = 6 } = {}) {
    const t = this.tracers[this._tracerIdx++ % this.tracers.length];
    t.start.set(from[0] ?? from.x, from[1] ?? from.y, from[2] ?? from.z);
    _v.set(to[0] ?? to.x, to[1] ?? to.y, to[2] ?? to.z).sub(t.start);
    t.total = _v.length();
    if (t.total < 1.5) { t.active = false; t.mesh.visible = false; return; }
    t.dir.copy(_v).divideScalar(t.total);
    t.travelled = 0; t.speed = speed; t.len = len; t.width = width;
    t.mesh.material.color.setHex(color);
    t.mesh.quaternion.setFromUnitVectors(Z, t.dir);
    t.active = true; t.mesh.visible = true;
  }

  _updateTracers(dt) {
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.travelled += t.speed * dt;
      const head = Math.min(t.travelled, t.total);
      const tail = Math.max(0, t.travelled - t.len);
      if (tail >= t.total) { t.active = false; t.mesh.visible = false; continue; }
      const seg = Math.max(0.05, head - tail);
      const mid = (head + tail) / 2;
      t.mesh.position.copy(t.start).addScaledVector(t.dir, mid);
      t.mesh.scale.set(t.width, t.width, seg);
      t.mesh.material.opacity = 0.85 * Math.min(1, (t.total - tail) / 4);
    }
  }

  // ---------------------------------------------------------------- particles
  _initParticles(n) {
    this.pN = n;
    this.pPos = new Float32Array(n * 3);
    this.pCol = new Float32Array(n * 3);
    this.pVel = new Float32Array(n * 3);
    this.pLife = new Float32Array(n);
    this.pMax = new Float32Array(n);
    this.pBase = new Float32Array(n * 3);
    this.pGrav = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    this.group.add(this.points);
    this._pIdx = 0;
    for (let i = 0; i < n; i++) this.pPos[i * 3 + 1] = -1000;
  }

  _emit(px, py, pz, vx, vy, vz, color, life, grav) {
    const i = this._pIdx++ % this.pN, k = i * 3;
    this.pPos[k] = px; this.pPos[k + 1] = py; this.pPos[k + 2] = pz;
    this.pVel[k] = vx; this.pVel[k + 1] = vy; this.pVel[k + 2] = vz;
    this.pBase[k] = ((color >> 16) & 255) / 255; this.pBase[k + 1] = ((color >> 8) & 255) / 255; this.pBase[k + 2] = (color & 255) / 255;
    this.pLife[i] = this.pMax[i] = life; this.pGrav[i] = grav;
  }

  _burst(point, normal, count, color, speed, life, grav, spread = 0.9) {
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * spread, ry = (Math.random() - 0.5) * spread, rz = (Math.random() - 0.5) * spread;
      const s = speed * (0.4 + Math.random() * 0.8);
      this._emit(point[0] + normal[0] * 0.02, point[1] + normal[1] * 0.02, point[2] + normal[2] * 0.02,
        (normal[0] + rx) * s, (normal[1] + ry) * s, (normal[2] + rz) * s, color, life * (0.6 + Math.random() * 0.6), grav);
    }
  }

  _updateParticles(dt) {
    for (let i = 0; i < this.pN; i++) {
      if (this.pLife[i] <= 0) continue;
      const k = i * 3;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) { this.pPos[k + 1] = -1000; this.pCol[k] = this.pCol[k + 1] = this.pCol[k + 2] = 0; continue; }
      this.pVel[k + 1] -= this.pGrav[i] * dt;
      this.pPos[k] += this.pVel[k] * dt; this.pPos[k + 1] += this.pVel[k + 1] * dt; this.pPos[k + 2] += this.pVel[k + 2] * dt;
      const f = this.pLife[i] / this.pMax[i];
      this.pCol[k] = this.pBase[k] * f; this.pCol[k + 1] = this.pBase[k + 1] * f; this.pCol[k + 2] = this.pBase[k + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  // ------------------------------------------------------------------- decals
  _initDecals(n) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.95)'); grad.addColorStop(0.45, 'rgba(10,10,12,0.8)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(0.16, 0.16);
    this.decals = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      m.visible = false; this.group.add(m);
      this.decals.push({ mesh: m, life: 0 });
    }
    this._decalIdx = 0;
  }

  _decal(point, normal) {
    const d = this.decals[this._decalIdx++ % this.decals.length];
    _v.set(normal[0], normal[1], normal[2]);
    d.mesh.quaternion.setFromUnitVectors(Z, _v);
    d.mesh.rotateZ(Math.random() * Math.PI * 2);
    d.mesh.position.set(point[0] + normal[0] * 0.01, point[1] + normal[1] * 0.01, point[2] + normal[2] * 0.01);
    const s = 0.8 + Math.random() * 0.6; d.mesh.scale.set(s, s, 1);
    d.life = 20; d.mesh.material.opacity = 1; d.mesh.visible = true;
  }

  // ------------------------------------------------------------------ impacts
  impactWorld(point, normal) {
    this._burst(point, normal, 7, 0xffb347, 5, 0.35, 14);
    this._burst(point, normal, 5, 0x8a8f9c, 1.6, 0.6, 1.5, 1.4);
    this._decal(point, normal);
  }

  impactFlesh(point, normal) {
    this._burst(point, normal, 9, 0xff4a4a, 3.2, 0.4, 10);
  }

  // ------------------------------------------------------------ damage numbers
  _initNumbers(n) {
    this.numbers = [];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('canvas'); c.width = 192; c.height = 96;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
      spr.visible = false; spr.renderOrder = 10;
      this.group.add(spr);
      this.numbers.push({ spr, canvas: c, tex, life: 0, vy: 0 });
    }
    this._numIdx = 0;
  }

  /** Floating damage number above a hit point. */
  damageNumber(point, damage, { head = false, killed = false } = {}) {
    const n = this.numbers[this._numIdx++ % this.numbers.length];
    const g = n.canvas.getContext('2d');
    g.clearRect(0, 0, 192, 96);
    g.font = `800 ${head ? 64 : 54}px "Segoe UI", system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineJoin = 'round';
    const txt = String(damage);
    g.strokeText(txt, 96, 48);
    g.fillStyle = killed ? '#ff4d4d' : head ? '#ffd23f' : '#ffffff';
    g.fillText(txt, 96, 48);
    n.tex.needsUpdate = true;
    n.base = new THREE.Vector3(point[0] + (Math.random() - 0.5) * 0.3, point[1] + 0.35, point[2] + (Math.random() - 0.5) * 0.3);
    n.spr.position.copy(n.base);
    n.life = n.max = 0.95; n.vy = 1.3;
    n.spr.material.opacity = 1; n.spr.visible = true;
  }

  // ------------------------------------------------------------------- update
  update(dt, camera) {
    this._updateTracers(dt);
    this._updateParticles(dt);
    for (const d of this.decals) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) { d.mesh.visible = false; continue; }
      if (d.life < 3) d.mesh.material.opacity = d.life / 3;
    }
    for (const n of this.numbers) {
      if (n.life <= 0) continue;
      n.life -= dt;
      if (n.life <= 0) { n.spr.visible = false; continue; }
      n.spr.position.y += n.vy * dt; n.vy *= Math.pow(0.04, dt);
      const f = n.life / n.max;
      n.spr.material.opacity = Math.min(1, f * 2.2);
      const dist = Math.max(2, n.spr.position.distanceTo(camera.position));
      const s = dist * 0.085 * (0.8 + 0.4 * (1 - f));
      n.spr.scale.set(s * 2, s, 1);
    }
  }
}
