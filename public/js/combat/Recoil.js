// Recoil: a view offset (radians) added to the camera on top of the player's own look angles.
// Bullets follow the camera, so recoil really moves your aim. If you pull the mouse against the
// recoil, the offset is "consumed" instead of recovering back up and overshooting.
// Pure math (no Three.js).

export const MAX_PUSH = 3.2;   // m/s per shot, before aiming reduces it

export class Recoil {
  constructor() { this.pitch = 0; this.yaw = 0; this.delay = 0; this.n = 0; }

  /**
   * One shot. The view does NOT climb any more; instead the shooter is pushed backwards a little.
   * Returns the push (m/s) to add to the player's backwards velocity: bigger for heavy weapons, smaller when aiming.
   */
  kick(def, adsT = 0) {
    const r = def.recoil;
    const k = 1 + (r.adsMult - 1) * adsT;
    this.delay = r.delay;
    return Math.min(MAX_PUSH, (0.25 + 0.7 * r.pitch) * k);
  }

  /**
   * The player moved their look angles by (dPitch, dYaw) radians this frame.
   * Movement opposing the recoil cancels it; returns what is left to apply to the player's own angles.
   */
  compensate(dPitch, dYaw) {
    let rp = dPitch, ry = dYaw;
    if (this.pitch > 0 && dPitch < 0) {
      const take = Math.min(this.pitch, -dPitch);
      this.pitch -= take; rp += take;
    }
    if (this.yaw * dYaw < 0) {
      const take = Math.min(Math.abs(this.yaw), Math.abs(dYaw));
      this.yaw -= Math.sign(this.yaw) * take;
      ry -= Math.sign(dYaw) * take;
    }
    return { dPitch: rp, dYaw: ry };
  }

  update(dt, def) {
    if (this.delay > 0) { this.delay -= dt; return; }
    const k = 1 - Math.exp(-def.recoil.recover * dt);
    this.pitch -= this.pitch * k;
    this.yaw -= this.yaw * k;
    if (this.pitch === 0 && this.yaw === 0) this.n = 0;      // pattern restarts once the gun has settled
    if (Math.abs(this.pitch) < 1e-5) this.pitch = 0;
    if (Math.abs(this.yaw) < 1e-5) this.yaw = 0;
  }

  reset() { this.pitch = 0; this.yaw = 0; this.delay = 0; this.n = 0; }
}
