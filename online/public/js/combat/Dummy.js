import * as THREE from 'three';
import { Health } from './Health.js';
import { playerHitboxes } from '../../../shared/combat.js';

// Training dummy: a damageable target with a head hitbox and a body hitbox.
// M2 uses it to verify weapons; M6 (Sandbox) builds the shooting range on top of it.

function ringTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#e9edf5'; g.fillRect(0, 0, 128, 128);
  const rings = [['#e9edf5', 60], ['#ff5a4d', 46], ['#e9edf5', 32], ['#ff5a4d', 18], ['#e9edf5', 7]];
  for (const [col, r] of rings) { g.fillStyle = col; g.beginPath(); g.arc(64, 64, r, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let sharedRing = null;

/** Player skins (see shared/cosmetics.js) are applied with applySkin(). */
export class Dummy {
  /**
   * @param {THREE.Scene} scene
   * @param {{x:number,y?:number,z:number,path?:{axis:'x'|'z',range:number,speed:number}, facing?:number}} o
   */
  constructor(scene, o) {
    this.scene = scene;
    this.home = { x: o.x, y: o.y ?? 0, z: o.z };
    this.path = o.path || null;
    this.health = new Health(100);
    this.deadAt = -Infinity;
    this.respawnDelay = 2.5;
    this.crouch = false;
    this.fall = 0;            // 0 standing .. 1 fallen
    this.flash = 0;
    this.phase = Math.random() * Math.PI * 2;

    const g = (this.group = new THREE.Group());
    g.position.set(this.home.x, this.home.y, this.home.z);
    g.rotation.y = o.facing ?? 0;
    this.rig = new THREE.Group();           // rotates when falling over (pivot at feet)
    g.add(this.rig);

    sharedRing ||= ringTexture();
    this.mats = [];
    const mat = (color, map) => { const m = new THREE.MeshStandardMaterial({ color, map, roughness: 0.7, metalness: 0.05, emissive: 0x000000 }); this.mats.push(m); return m; };
    const add = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; this.rig.add(mesh); return mesh; };
    add(new THREE.BoxGeometry(0.45, 0.8, 0.26), mat(0x3a4256), 0, 0.4, 0);                  // legs
    add(new THREE.BoxGeometry(0.58, 0.62, 0.3), mat(0xffffff, sharedRing), 0, 1.1, 0);       // torso (target rings face -z... see below)
    add(new THREE.BoxGeometry(0.12, 0.56, 0.16), mat(0x3a4256), 0.37, 1.12, 0);              // arms
    add(new THREE.BoxGeometry(0.12, 0.56, 0.16), mat(0x3a4256), -0.37, 1.12, 0);
    add(new THREE.SphereGeometry(0.15, 20, 14), mat(0xffd23f), 0, 1.6, 0);                   // head

    // HP label
    this.label = document.createElement('canvas'); this.label.width = 256; this.label.height = 72;
    this.labelTex = new THREE.CanvasTexture(this.label); this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthWrite: false }));
    this.sprite.scale.set(1.3, 0.37, 1);
    this.sprite.position.y = 2.1;
    g.add(this.sprite);
    this._drawLabel();

    scene.add(g);
  }

  get alive() { return this.health.alive; }
  get position() { return this.group.position; }

  /** Hitboxes in world space. Body: legs+torso+arms. Head: sphere's bounding cube. */
  getHitboxes() {
    const p = this.group.position;
    return playerHitboxes(p.x, p.y, p.z, this.crouch, this.group.rotation.y);
  }

  /** Remote players crouch: shrink the model to match the (smaller) hitbox. */
  setCrouch(c) {
    this.crouch = !!c;
    this.rig.scale.y = c ? 1.15 / 1.75 : 1;
    this.sprite.position.y = c ? 1.5 : 2.1;
  }

  takeDamage(amount, info = {}) {
    const res = this.health.takeDamage(amount, info.now ?? 0);
    if (res.dealt > 0) {
      this.flash = 1;
      this._drawLabel();
      if (res.killed) this.deadAt = info.now ?? performance.now() / 1000;  // same clock the game loop uses
    }
    return res;
  }

  setName(n) { this.nameText = n; this._drawLabel(); }

  /** Dress the body in a skin: { body, limbs, head, glow?, alpha?, anim? }. */
  applySkin(skin) {
    this.skin = skin; const [legs, torso, armL, armR, head] = this.mats;
    legs.color.setHex(skin.limbs); armL.color.setHex(skin.limbs); armR.color.setHex(skin.limbs);
    torso.map = null; torso.color.setHex(skin.body); torso.needsUpdate = true; head.color.setHex(skin.head);
    this.glow = skin.glow || 0;
    for (const m of this.mats) { m.emissive.setHex(this.glow); m.emissiveIntensity = 1; m.transparent = (skin.alpha ?? 1) < 1; m.opacity = skin.alpha ?? 1; m.needsUpdate = true; }
  }

  /** Mirror server-side health (remote players). */
  setHealth(hp, alive) {
    this.health.hp = hp; this.health.alive = alive;
    if (!alive) this.deadAt = performance.now() / 1000;
    this._drawLabel();
  }

  reset() {
    this.health.reset();
    this.fall = 0; this.deadAt = -Infinity;
    this._drawLabel();
  }

  _drawLabel() {
    const g = this.label.getContext('2d');
    g.clearRect(0, 0, 256, 72);
    const r = this.health.ratio;
    g.fillStyle = 'rgba(8,10,16,0.78)'; g.beginPath(); g.roundRect(4, 4, 248, 64, 12); g.fill();
    g.fillStyle = '#2a3142'; g.beginPath(); g.roundRect(16, 46, 224, 12, 6); g.fill();
    g.fillStyle = r > 0.5 ? '#4cd964' : r > 0.25 ? '#ffb703' : '#ff4d4d';
    if (r > 0) { g.beginPath(); g.roundRect(16, 46, Math.max(10, 224 * r), 12, 6); g.fill(); }
    g.font = '700 28px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#e6ebf5'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(this.health.alive ? (this.nameText ?? `HP: ${Math.ceil(this.health.hp)}/${this.health.max}`) : 'DOWN', 128, 25);
    this.labelTex.needsUpdate = true;
  }

  update(dt, now) {
    // Respawn after being down for a while
    if (!this.health.alive && now - this.deadAt > this.respawnDelay) this.reset();
    // Fall over / stand up
    const target = this.health.alive ? 0 : 1;
    this.fall += (target - this.fall) * Math.min(1, dt * (target ? 9 : 6));
    if (Math.abs(this.fall - target) < 0.002) this.fall = target;
    this.rig.rotation.x = -this.fall * Math.PI / 2;
    // Moving path
    if (this.path && this.health.alive) {
      this.phase += dt * (this.path.speed / Math.max(0.1, this.path.range));
      const off = Math.sin(this.phase) * this.path.range;
      if (this.path.axis === 'x') this.group.position.x = this.home.x + off; else this.group.position.z = this.home.z + off;
    }
    // Hit flash
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 7);
      for (const m of this.mats) m.emissive.setRGB(this.flash * 0.9, this.flash * 0.1, this.flash * 0.05);
      if (this.flash === 0 && this.glow) for (const m of this.mats) m.emissive.setHex(this.glow);   // the skin's glow comes back after the hit flash
    }
    // Animated skins
    const sk = this.skin;
    if (sk && sk.anim && this.flash <= 0) {
      if (sk.anim === 'pulse') for (const m of this.mats) m.emissiveIntensity = 0.6 + 0.6 * Math.sin(now * 4);
      else if (sk.anim === 'rainbow') {
        const h = (now * 0.15) % 1, [legs, torso, armL, armR, head] = this.mats;
        for (const m of [legs, armL, armR]) m.color.setHSL(h, 0.75, 0.4);
        torso.color.setHSL((h + 0.12) % 1, 0.85, 0.6); head.color.setHSL((h + 0.5) % 1, 0.6, 0.85);
        for (const m of this.mats) m.emissive.setHSL(h, 1, 0.22);
      }
    }
  }
}
