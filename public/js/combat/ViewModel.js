import * as THREE from 'three';
import { buildWeaponModel } from './WeaponModel.js';

// First-person weapon model. Rendered in its OWN scene/camera on top of the world (depth cleared),
// so the gun never clips into walls and keeps a stable size when the main FOV zooms for ADS.
// All animation is procedural: idle sway, walk bob, sprint pose, equip, reload, recoil kick, muzzle flash.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,235,1)'); grad.addColorStop(0.25, 'rgba(255,200,90,0.9)'); grad.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  g.translate(64, 64); g.fillStyle = 'rgba(255,230,160,0.9)';
  for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, -3); g.lineTo(60, 0); g.lineTo(0, 3); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2e38, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(0.6, 1, 0.8); this.scene.add(key);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3);
    this.scene.add(this.flashLight);

    this.root = new THREE.Group();          // positioned/rotated every frame
    this.scene.add(this.root);
    this.models = new Map();
    this.def = null;
    this.model = null;

    this.flashMat = new THREE.MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), this.flashMat);
    this.flashMesh.visible = false;
    this.flashT = 0;

    // animation state
    this.kickZ = 0; this.kickRot = 0; this.kickYaw = 0;
    this.swayX = 0; this.swayY = 0;
    this.bobPhase = 0; this.bobAmt = 0;
    this.sprintT = 0; this.adsS = 0;
    this.equipT = 1; this.equipDur = 0.4;
    this.pumpT = 1;
    this.time = 0;
    this.visible = true;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  _build(def) { return buildWeaponModel(def); }

  setWeapon(def) {
    if (this.model) this.root.remove(this.model);
    this.def = def;
    if (!def) { this.model = null; return; }
    if (!this.models.has(def.id)) this.models.set(def.id, this._build(def));
    this.model = this.models.get(def.id);
    this.root.add(this.model);
    this.model.userData.muzzle.add(this.flashMesh);
    this.flashMesh.visible = false;
    this.kickZ = this.kickRot = this.kickYaw = 0;
  }

  /** Start the raise animation (duration = the weapon's equip time). */
  equip(duration) { this.equipT = 0; this.equipDur = Math.max(0.1, duration); }

  onFire(def, adsT) {
    if (def.melee) { this.kickZ -= 0.07; this.kickRot -= 0.7; this.kickYaw += 0.3; return; }      // stab
    if (def.heal) { this.kickZ += 0.05; this.kickRot += 0.5; return; }
    if (def.grenade) { this.kickZ += 0.09; this.kickRot += 0.9; return; }       // throw
    if (def.grapple) { this.kickZ += 0.06; this.kickRot += 0.6; return; }
    const p = def.recoil.pitch;
    const k = 1 - 0.45 * adsT;
    this.kickZ += (0.018 + p * 0.012) * k;
    this.kickRot += (0.02 + p * 0.03) * k;
    this.kickYaw += (Math.random() - 0.5) * 0.02 * k;
    this.flashT = 0.045;
    this.flashMesh.rotation.z = Math.random() * Math.PI * 2;
    const s = (0.7 + Math.random() * 0.6) * (1 - 0.5 * adsT) * (def.sound === 'shotgun' || def.sound === 'cannon' || def.sound === 'sniper' ? 1.6 : 1);
    this.flashMesh.scale.set(s, s, 1);
    if (def.fire.mode === 'semi' && this.model?.userData.pumps.length) this.pumpT = -0.25; // shotgun pump after a delay
  }

  /** Muzzle position in CAMERA space (the view camera sits at the origin looking down -Z). */
  getMuzzleCameraPos(out = new THREE.Vector3()) {
    if (!this.model) return out.set(0.1, -0.1, -0.8);
    this.root.updateMatrixWorld(true);
    return this.model.userData.muzzle.getWorldPosition(out);
  }

  /**
   * @param {object} s { adsT, speedRatio, onGround, sprinting, reloadProgress, reloadType, equipActive, lookDX, lookDY, hidden }
   */
  update(dt, s) {
    this.time += dt;
    if (!this.model || !this.def) { this.root.visible = false; return; }
    const def = this.def, m = def.model;
    const ads = s.adsT;
    const scoped = def.ads.scope && ads > 0.85;
    this.root.visible = !s.hidden && !scoped;
    this.flashMesh.visible = this.flashT > 0 && this.root.visible;

    // Spring for recoil kick
    const k = 260, c = 24;
    this._kv = this._kv || { z: 0, r: 0, y: 0 };
    this._kv.z += (-k * this.kickZ - c * this._kv.z) * dt; this.kickZ += this._kv.z * dt;
    this._kv.r += (-k * this.kickRot - c * this._kv.r) * dt; this.kickRot += this._kv.r * dt;
    this._kv.y += (-k * this.kickYaw - c * this._kv.y) * dt; this.kickYaw += this._kv.y * dt;

    // Sway from looking around
    const tx = clamp(-s.lookDX * 0.0006, -0.04, 0.04), ty = clamp(s.lookDY * 0.0006, -0.04, 0.04);
    this.swayX += (tx - this.swayX) * Math.min(1, dt * 9);
    this.swayY += (ty - this.swayY) * Math.min(1, dt * 9);

    // Walk bob
    const moving = s.onGround ? s.speedRatio : 0;
    this.bobAmt += (moving - this.bobAmt) * Math.min(1, dt * 8);
    this.bobPhase += dt * (6 + 5 * Math.min(1.5, s.speedRatio)) * (moving > 0.05 ? 1 : 0);
    const adsDamp = 1 - 0.85 * ads;

    // Sprint pose (not while shooting/aiming)
    this.sprintT += ((s.sprinting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 9);

    // Base transform: hip -> ads
    const px = lerp(m.hip[0], m.ads[0], ads), py = lerp(m.hip[1], m.ads[1], ads), pz = lerp(m.hip[2], m.ads[2], ads);
    let x = px, y = py, z = pz, rx = 0, ry = 0, rz = 0;

    // idle breathing
    y += Math.sin(this.time * 1.6) * 0.0018 * adsDamp;
    x += Math.cos(this.time * 0.9) * 0.0012 * adsDamp;
    // bob
    x += Math.cos(this.bobPhase) * 0.011 * this.bobAmt * adsDamp;
    y += Math.abs(Math.sin(this.bobPhase)) * -0.012 * this.bobAmt * adsDamp;
    rz += Math.cos(this.bobPhase) * 0.02 * this.bobAmt * adsDamp;
    // look sway
    x += this.swayX * adsDamp; y += this.swayY * adsDamp;
    ry += this.swayX * 1.2 * adsDamp; rx += this.swayY * 1.2 * adsDamp;
    // sprint
    x += 0.05 * this.sprintT; y -= 0.06 * this.sprintT; z += 0.02 * this.sprintT;
    rx += 0.35 * this.sprintT; ry += 0.6 * this.sprintT; rz += 0.1 * this.sprintT;
    // recoil kick
    z += this.kickZ; rx += this.kickRot; ry += this.kickYaw;

    // equip
    if (this.equipT < 1) {
      this.equipT = Math.min(1, this.equipT + dt / this.equipDur);
      const e = 1 - smooth(0, 1, this.equipT);
      y -= e * 0.32; rx -= e * 0.9; x += e * 0.05;
    }

    // reload
    const p = s.reloadProgress;
    let magDrop = 0;
    if (p >= 0) {
      if (s.reloadType === 'shell') {
        const w = smooth(0, 0.12, p) * (1 - smooth(0.88, 1, p));
        x -= 0.03 * w; y -= 0.05 * w; rx += 0.45 * w; rz += 0.5 * w;
        y += Math.sin(p * Math.PI * 14) * 0.008 * w;
      } else {
        const w = smooth(0, 0.2, p) * (1 - smooth(0.78, 1, p));
        x -= 0.06 * w; y -= 0.1 * w; z += 0.04 * w; rx += 0.5 * w; rz += 0.7 * w; ry -= 0.25 * w;
        magDrop = smooth(0.25, 0.4, p) - smooth(0.5, 0.65, p);
        const slap = smooth(0.68, 0.74, p) * (1 - smooth(0.74, 0.82, p));  // quick bump when the mag seats
        y -= slap * 0.012; z += slap * 0.012;
      }
    }
    for (const mag of this.model.userData.mags) {
      mag.position.y = mag.userData.home.y - magDrop * 0.22;
      mag.position.x = mag.userData.home.x + magDrop * 0.02;
    }

    // shotgun pump (slides back & forward after the shot)
    if (this.model.userData.pumps.length) {
      if (this.pumpT < 1) this.pumpT = Math.min(1, this.pumpT + dt / 0.35);
      const pt = clamp(this.pumpT, 0, 1);
      const slide = this.pumpT < 0 ? 0 : Math.sin(pt * Math.PI) * 0.12;
      for (const pm of this.model.userData.pumps) pm.position.z = pm.userData.home.z + slide;
    }

    this.root.position.set(x, y, z);
    this.root.rotation.set(rx, ry, rz);

    // muzzle flash + light
    if (this.flashT > 0) {
      this.flashT -= dt;
      const mp = this.getMuzzleCameraPos(this._tmp || (this._tmp = new THREE.Vector3()));
      this.flashLight.position.copy(mp);
      this.flashLight.intensity = 6 * clamp(this.flashT / 0.045, 0, 1);
      if (this.flashT <= 0) { this.flashMesh.visible = false; this.flashLight.intensity = 0; }
    }
  }
}
