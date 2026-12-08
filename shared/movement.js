// Server-side movement validation (pure). Clients move themselves (so the game feels instant), but the server only
// accepts a new position if it could really have been reached: not too fast, not through walls, not floating.
// Anything else is rejected and the client is snapped back to its last good position.

export const MV = {
  halfW: 0.3, hStand: 1.8, hCrouch: 1.15,
  maxSpeed: 10.5,         // walking is 5.5 m/s; the margin covers weapon speed bonuses and network jitter (dashes use the boost limit)
  maxSpeedBoost: 32,      // while the SERVER knows you are being flung (grappling hook, shockwave)
  maxSpeedCrouch: 6.5,    // crouch walk is 2.8 m/s
  jumpSpeed: 8.0, gravity: 24,
  tol: 0.55,              // vertical tolerance (step-ups, message timing)
  groundEps: 0.12,
};

/** Highest solid surface under a player standing at (x, y, z): the max over five sample points of the feet box. */
export function supportHeight(world, x, y, z, halfW = MV.halfW) {
  let best = -Infinity;
  for (const [dx, dz] of [[0, 0], [halfW, halfW], [-halfW, halfW], [halfW, -halfW], [-halfW, -halfW]]) {
    const hit = world.raycast([x + dx, y + 0.45, z + dz], [0, -1, 0], 200);
    if (hit && hit.point[1] > best) best = hit.point[1];
  }
  return best;
}

export class MoveValidator {
  constructor(world) { this.world = world; this.reset([0, 0, 0]); }

  /** Call when the player is (re)spawned or teleported by the server. */
  reset(pos) {
    this.pos = [...pos]; this.budget = 2; this.crouchT = 0; this.noFall = 0;
  }

  _overlaps(x, y, z, h) { return this.world.overlaps([x, y + 0.03, z], MV.halfW - 0.03, h - 0.06); }

  /**
   * @param {number[]} next  claimed feet position
   * @param {number} dt      seconds since the last accepted message
   * @param {boolean} crouch
   * @returns {{ok:boolean, reason?:string}}  (state advances only when ok)
   */
  check(next, dt, crouch, boost = false) {
    dt = Math.min(0.25, Math.max(0, dt));
    const prev = this.pos, h = crouch ? MV.hCrouch : MV.hStand;
    const crouchT = crouch ? this.crouchT + dt : 0;

    // 1. horizontal speed (a token bucket, so lag bursts are fine but sustained speed-hacking is not)
    const limit = boost ? MV.maxSpeedBoost : crouch && crouchT > 0.3 ? MV.maxSpeedCrouch : MV.maxSpeed;
    const budget = Math.min(limit * 0.4 + 0.5, this.budget + limit * dt);
    const dist = Math.hypot(next[0] - prev[0], next[2] - prev[2]);
    if (dist > budget + 1e-6) return { ok: false, reason: 'speed' };

    // 1b. never outside the arena (a grappling hook could once carry you onto the top of the outer wall)
    const bd = this.world.bounds;
    if (bd && (Math.abs(next[0]) > bd.half - MV.halfW + 0.1 || Math.abs(next[2]) > bd.half - MV.halfW + 0.1 || next[1] > bd.ceil)) return { ok: false, reason: 'bounds' };

    // 2. never inside a wall, and not through one between two messages (sweep at the higher of the two feet heights,
    //    which allows the client's instant step-ups and drops)
    if (this._overlaps(next[0], next[1], next[2], h)) return { ok: false, reason: 'wall' };
    const steps = Math.ceil(Math.max(dist, Math.abs(next[1] - prev[1])) / 0.15);
    const yHi = Math.max(prev[1], next[1]);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this._overlaps(prev[0] + (next[0] - prev[0]) * t, yHi, prev[2] + (next[2] - prev[2]) * t, h)) return { ok: false, reason: 'wall' };
    }

    // 3. no flying: while airborne you may rise for at most ~0.5 s in total (a jump's ascent is 0.33 s); every moment
    //    spent falling pays that time back, so bunny-hopping works but hovering, climbing the air or flying doesn't
    const support = supportHeight(this.world, next[0], next[1], next[2]);
    const grounded = next[1] - support <= MV.groundEps;
    const dy = next[1] - prev[1];
    let noFall = this.noFall;
    if (grounded || boost) noFall = 0;
    else {
      if (dy > MV.jumpSpeed * 1.15 * dt + 0.4) return { ok: false, reason: 'fly' };
      if (dy < -0.02) noFall = Math.max(0, noFall - 2 * dt); else noFall += dt;
      if (noFall > 0.5) return { ok: false, reason: 'fly' };
    }

    this.pos = [next[0], next[1], next[2]]; this.budget = budget - dist; this.crouchT = crouchT; this.noFall = noFall;
    return { ok: true };
  }
}
