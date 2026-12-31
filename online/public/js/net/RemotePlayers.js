import { Dummy } from '../combat/Dummy.js';
import { MAX_HP } from '../../../shared/pickups.js';
import { getSkin, tagText } from '../../../shared/cosmetics.js';

// The other players. Each one is drawn with the same body model as the training dummies, smoothed between
// the server's snapshots. They are only *visuals* + cosmetic hit targets (for local tracers/impacts): the real
// damage is decided by the server.
export class RemotePlayers {
  constructor(scene) {
    this.scene = scene;
    this.map = new Map();
    this.targets = [];      // what the local weapon system raycasts against (cosmetic)
  }

  sync(list, myId) {
    const seen = new Set();
    for (const s of list) {
      if (s.id === myId) continue;
      seen.add(s.id);
      let r = this.map.get(s.id);
      if (!r) {
        const d = new Dummy(this.scene, { x: s.x, y: s.y, z: s.z, facing: 0 });
        d.respawnDelay = Infinity; d.setName(tagText(s.tg) + s.name); d.health.max = d.health.hp = MAX_HP; d.applySkin(getSkin(s.sk));
        r = { id: s.id, d, tx: s.x, ty: s.y, tz: s.z, tyaw: s.yaw, hp: 100, sk: s.sk, tg: JSON.stringify(s.tg || []), name: s.name };
        r.target = { id: s.id, group: d.group, get crouch() { return d.crouch; }, get alive() { return d.alive; }, getHitboxes: () => d.getHitboxes(), takeDamage: () => ({ killed: false, dealt: 0, hp: d.health.hp, max: 100 }) };
        this.map.set(s.id, r); this.targets.push(r.target);
        d.group.position.set(s.x, s.y, s.z);
      }
      r.tx = s.x; r.ty = s.y; r.tz = s.z; r.tyaw = s.yaw;
      if (r.sk !== s.sk) { r.sk = s.sk; r.d.applySkin(getSkin(s.sk)); }
      const tg = JSON.stringify(s.tg || []); if (tg !== r.tg || r.name !== s.name) { r.tg = tg; r.name = s.name; r.d.setName(tagText(s.tg) + s.name); }
      if (!!s.cr !== r.d.crouch) r.d.setCrouch(!!s.cr);
      if (r.hp !== s.hp || r.d.alive !== s.alive) { r.hp = s.hp; r.d.setHealth(s.hp, s.alive); }
    }
    for (const [id, r] of this.map) if (!seen.has(id)) this.remove(id);
  }

  remove(id) {
    const r = this.map.get(id); if (!r) return;
    this.scene.remove(r.d.group); this.map.delete(id);
    const i = this.targets.indexOf(r.target); if (i >= 0) this.targets.splice(i, 1);
  }

  clear() { for (const id of [...this.map.keys()]) this.remove(id); }

  update(dt, now) {
    const k = 1 - Math.exp(-dt * 16);
    for (const r of this.map.values()) {
      const g = r.d.group;
      if (Math.hypot(r.tx - g.position.x, r.tz - g.position.z) > 6) g.position.set(r.tx, r.ty, r.tz);   // teleport (respawn)
      else { g.position.x += (r.tx - g.position.x) * k; g.position.y += (r.ty - g.position.y) * k; g.position.z += (r.tz - g.position.z) * k; }
      let dy = (r.tyaw + Math.PI) - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      g.rotation.y += dy * k;
      r.d.update(dt, now);
    }
  }
}
