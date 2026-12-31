// Damage direction arrow around the crosshair, and footsteps (yours and nearby enemies', left/right by where they are).
export class Feedback {
  constructor(sfx) {
    this.sfx = sfx; this.from = null; this.fade = 0; this.walked = new Map(); this.last = new Map();
    const el = (this.el = document.createElement('div'));
    el.style.cssText = 'position:fixed;left:50%;top:50%;width:200px;height:200px;margin:-100px 0 0 -100px;border-radius:50%;border:8px solid transparent;border-top-color:#ff4a4a;pointer-events:none;opacity:0;z-index:5';
    document.body.appendChild(el);
  }
  hurtFrom(pos) { this.from = [pos[0], pos[1], pos[2]]; this.fade = 1.2; }
  /** Angle of a point relative to where the player looks: 0 = ahead, positive = right. */
  static bearing(player, pos) {
    const dx = pos[0] - player.pos[0], dz = pos[2] - player.pos[2], s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    return Math.atan2(dx * c - dz * s, -dx * s - dz * c);
  }
  _walk(id, x, y, z, stride) {
    const was = this.last.get(id); this.last.set(id, [x, y, z]);
    if (!was) return false;
    const d = Math.hypot(x - was[0], z - was[2]);
    if (d > 1.5 || Math.abs(y - was[1]) > 0.2) return false;          // respawns, jumps and falls are silent
    const total = (this.walked.get(id) || 0) + d;
    this.walked.set(id, total % stride);
    return total >= stride;
  }
  update(dt, player, others) {
    this.fade = Math.max(0, this.fade - dt);
    this.el.style.opacity = Math.min(1, this.fade);
    if (this.from && this.fade > 0) this.el.style.transform = `rotate(${Feedback.bearing(player, this.from)}rad)`;
    const p = player.pos;
    if (this._walk('me', p[0], p[1], p[2], 2.2) && !player.inAir && !player.crouching) this.sfx.step(0.12, 0);   // crouching is quiet
    others.forEach((t, i) => {
      const g = t.group; if (!g || !t.alive || g.visible === false || t.crouch || t.body?.crouching) return;
      const q = [g.position.x, g.position.y, g.position.z];
      if (!this._walk(t.id || 't' + i, q[0], q[1], q[2], 2.2)) return;
      const near = 1 - Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 18;
      if (near > 0) this.sfx.step(0.4 * near, Math.sin(Feedback.bearing(player, q)));
    });
  }
}
