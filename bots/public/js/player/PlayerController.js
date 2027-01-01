// PlayerController: movement + look. No Three.js import; it only writes plain
// numbers to a camera-like object, so the same rules can run on the server later.

export const PLAYER = {
  halfWidth: 0.3,
  heightStand: 1.8,
  heightCrouch: 1.15,
  eyeStand: 1.65,
  eyeCrouch: 1.0,
  walkSpeed: 5.5,
  dashSpeed: 19,          // m/s during a dash
  dashTime: 0.2,          // a dash lasts 0.2 s (about 3.8 m)
  dashCooldown: 1.5,
  crouchSpeed: 2.8,
  groundAccel: 70,
  airAccel: 14,
  friction: 12,
  gravity: 24,
  jumpSpeed: 8.0,
  maxFall: 50,
  stepHeight: 0.35,
};

const MAX_PITCH = Math.PI / 2 - 0.01;

export class PlayerController {
  constructor(world) {
    this.world = world;
    this.pos = [0, 0, 0];      // feet center
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.crouching = false;
    this.sprinting = false;   // (no sprint any more; kept false for the view model)
    this.airTime = 0; this.dashT = 0; this.dashCd = 0; this.dash = null; this.dashed = false;
    this.height = PLAYER.heightStand;
    this.eye = PLAYER.eyeStand;  // smoothed eye height
    this.push = [0, 0];     // weapon push-back velocity (x, z)
    this.grapple = null;    // active grappling hook {target, speed, left}
    this.bobTime = 0;
    this.bobAmount = 0;
    this.camOffset = 0;   // smooths instant step-ups (camera eases instead of snapping)
  }

  spawn(x, y, z, yaw = 0) {
    this.pos = [x, y, z];
    this.vel = [0, 0, 0];
    this.yaw = yaw;
    this.pitch = 0;
    this.onGround = false;
    this.crouching = false;
    this.height = PLAYER.heightStand;
    this.eye = PLAYER.eyeStand;
    this.push = [0, 0]; this.camOffset = 0; this.grapple = null; this.airTime = 0; this.dashT = 0; this.dashCd = 0; this.dash = null; this.flying = false;
  }

  /** In the air for spread purposes: a short grace period so stairs, ramps and tiny drops do not flip the state every frame. */
  get inAir() { return this.airTime > 0.15; }

  get speed() { return Math.hypot(this.vel[0], this.vel[2]); }

  /** Rotate the view by exact angle deltas (radians). yaw > 0 turns left, pitch > 0 looks up. */
  rotate(dYaw, dPitch) {
    this.yaw += dYaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dPitch));
  }

  /** Mouse look. dx/dy in pixels, sens in radians/pixel. */
  look(dx, dy, sens) {
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
  }

  /**
   * Advance simulation by dt (call with small fixed-ish steps).
   * cmd = { forward, right, jump, sprint, crouch } where forward/right in [-1,1].
   */
  update(dt, cmd) {
    // --- Crouch (can't stand up if something is overhead) ---
    if (cmd.crouch) {
      this.crouching = true;
    } else if (this.crouching) {
      const test = [this.pos[0], this.pos[1], this.pos[2]];
      if (!this.world.overlaps(test, PLAYER.halfWidth, PLAYER.heightStand)) this.crouching = false;
    }
    this.height = this.crouching ? PLAYER.heightCrouch : PLAYER.heightStand;

    // --- Wish direction in world space ---
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // yaw 0 faces -Z. forward = (-sin, -cos); right = (cos, -sin)
    let wx = -sin * cmd.forward + cos * cmd.right;
    let wz = -cos * cmd.forward - sin * cmd.right;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-6) { wx /= wl; wz /= wl; } else { wx = 0; wz = 0; }

    let maxSpeed = PLAYER.walkSpeed;
    if (this.crouching) maxSpeed = PLAYER.crouchSpeed;
    maxSpeed *= cmd.speedMult ?? 1;   // weapon weight / aiming down sights

    // --- Grappling hook: while reeling in, the pull replaces normal movement ---
    const pulling = this.grapple ? this._pull(dt, cmd) : false;

    // --- Dash: a short burst of speed in the direction you are moving. In the air it follows where you look (up or down too). ---
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.dashed = false;
    if (cmd.dash && this.dashCd <= 0 && !pulling) {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), air = this.inAir;
      const fx = -sin * (air ? cp : 1), fy = air ? sp : 0, fz = -cos * (air ? cp : 1);   // forward (3D in the air)
      let dx = fx * cmd.forward + cos * cmd.right, dy = fy * cmd.forward, dz = fz * cmd.forward - sin * cmd.right;
      if (Math.hypot(dx, dy, dz) < 1e-6) { dx = fx; dy = fy; dz = fz; }               // no keys held: dash where you look
      const l = Math.hypot(dx, dy, dz); this.dash = [dx / l, dy / l, dz / l];
      this.dashT = PLAYER.dashTime; this.dashCd = PLAYER.dashCooldown; this.dashed = true;
      if (this.dash[1] > 0.1) { this.onGround = false; this.airTime = 1; }
    }
    // --- Developer flight: V toggles it (the server only allows it for the developer account) ---
    let flying = false;
    if (this.flying && !pulling) {
      flying = true; this.dashT = 0; const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), S = 16;
      this.vel[0] = (-sin * cp * cmd.forward + cos * cmd.right) * S;
      this.vel[1] = sp * cmd.forward * S + ((cmd.jump ? 1 : 0) - (cmd.crouch ? 1 : 0)) * 12;
      this.vel[2] = (-cos * cp * cmd.forward - sin * cmd.right) * S;
      this.onGround = false; this.airTime = 0;
    }
    let dashing = false;
    if (this.dashT > 0 && !pulling && !flying) {
      this.dashT -= dt; dashing = true;
      const d = this.dash, s = PLAYER.dashSpeed;
      this.vel[0] = d[0] * s; this.vel[2] = d[2] * s; this.vel[1] = d[1] !== 0 || !this.onGround ? d[1] * s : -2;   // (-2 keeps a ground dash on the ground)
      if (this.dashT <= 0) { dashing = false; this.vel[0] = d[0] * 7; this.vel[2] = d[2] * 7; this.vel[1] = d[1] * 7; }
    }

    // --- Horizontal velocity ---
    const hasInput = wl > 1e-6;
    if (!pulling && !dashing && !flying) {
    if (this.onGround) {
      // Friction when no input
      if (!hasInput) {
        const sp = this.speed;
        if (sp > 0) {
          const drop = Math.min(sp, PLAYER.friction * Math.max(sp, 2) * dt);
          const k = (sp - drop) / sp;
          this.vel[0] *= k; this.vel[2] *= k;
        }
      } else {
        this._approach(wx * maxSpeed, wz * maxSpeed, PLAYER.groundAccel * dt);
      }
    } else if (hasInput) {
      // Air control: gentle steering, never exceeds the greater of maxSpeed / current speed
      const cur = this.speed;
      const target = Math.max(maxSpeed, cur);
      const tx = wx * target, tz = wz * target;
      this._approach(tx, tz, PLAYER.airAccel * dt);
      const sp = this.speed;
      if (sp > target) { const k = target / sp; this.vel[0] *= k; this.vel[2] *= k; }
    }

    // --- Vertical ---
    if (cmd.jump && this.onGround && !this.crouching) {
      this.vel[1] = PLAYER.jumpSpeed;
      this.onGround = false; this.airTime = 1;
    }
    this.vel[1] -= PLAYER.gravity * dt;
    if (this.vel[1] < -PLAYER.maxFall) this.vel[1] = -PLAYER.maxFall;
    }

    // --- Move with collision ---
    // Weapon push-back (extra velocity from shooting) fades quickly; it moves you through the same collision code
    const pk = Math.exp(-dt * 9);
    const delta = [(this.vel[0] + this.push[0]) * dt, this.vel[1] * dt, (this.vel[2] + this.push[1]) * dt];
    this.push[0] *= pk; this.push[1] *= pk;
    const before = [this.pos[0], this.pos[2]];
    const r = this.world.moveBox(this.pos, PLAYER.halfWidth, this.height, delta, {
      stepHeight: PLAYER.stepHeight,
      grounded: this.onGround,
      vy: this.vel[1],
    });
    // Keep the camera where it was after a step-up, then ease it to the new height.
    this.camOffset -= r.stepDy;
    this.camOffset *= Math.exp(-dt * 16);
    if (Math.abs(this.camOffset) < 1e-4) this.camOffset = 0;
    if (pulling && (r.hitX || r.hitZ || r.hitY)) this.grapple = null;     // bumped into something: let go
    if (dashing && (r.hitX || r.hitZ || (r.hitY && this.dash[1] > 0.1))) {
      this.dashT = 0;
      const h = Math.hypot(this.vel[0], this.vel[2]);
      if (h > 7) { this.vel[0] *= 7 / h; this.vel[2] *= 7 / h; }   // drop to the normal post-dash speed, never keep 19 m/s
      this.vel[1] = Math.min(this.vel[1], 7);
    }   // a wall stops the dash
    if (r.hitX) this.vel[0] = 0;
    if (r.hitZ) this.vel[2] = 0;
    if (r.hitY) this.vel[1] = 0;
    // Landing; also stay grounded when walking down tiny steps (vel kept at 0 by gravity+floor).
    this.onGround = r.onGround;
    this.airTime = this.onGround ? 0 : this.airTime + dt;
    // Never outside the arena (the grappling hook used to be able to carry you onto the top of the outer wall)
    const bd = this.world.bounds;
    if (bd) { const L = bd.half - PLAYER.halfWidth - 0.01; this.pos[0] = Math.max(-L, Math.min(L, this.pos[0])); this.pos[2] = Math.max(-L, Math.min(L, this.pos[2])); this.pos[1] = Math.min(this.pos[1], bd.ceil - this.height); }

    // Safety net: fell out of the world.
    if (this.pos[1] < -50) this.spawn(0, 1, 0, this.yaw);

    // --- Smooth eye height + head bob ---
    const targetEye = this.crouching ? PLAYER.eyeCrouch : PLAYER.eyeStand;
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 14);
    const moved = Math.hypot(this.pos[0] - before[0], this.pos[2] - before[1]) / Math.max(dt, 1e-6);
    const bobTarget = this.onGround ? Math.min(1, moved / PLAYER.walkSpeed) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 10);
    this.bobTime += dt * (moved > 0.1 ? 9 : 0);
  }

  _approach(tx, tz, maxDelta) {
    const dx = tx - this.vel[0], dz = tz - this.vel[2];
    const dl = Math.hypot(dx, dz);
    if (dl <= maxDelta || dl < 1e-6) { this.vel[0] = tx; this.vel[2] = tz; return; }
    this.vel[0] += (dx / dl) * maxDelta;
    this.vel[2] += (dz / dl) * maxDelta;
  }

  /**
   * Write position/rotation to anything with position.set / rotation.set.
   * extra: { pitch, yaw, roll } view offsets (recoil, damage flinch) and { y } vertical offset (death cam).
   */
  applyToCamera(camera, extra = null) {
    const bobY = Math.sin(this.bobTime * 2) * 0.035 * this.bobAmount;
    const bobX = Math.cos(this.bobTime) * 0.02 * this.bobAmount;
    const ex = extra || {};
    camera.position.set(this.pos[0], this.pos[1] + this.eye + bobY + this.camOffset + (ex.y || 0), this.pos[2]);
    const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + (ex.pitch || 0)));
    camera.rotation.set(pitch, this.yaw + (ex.yaw || 0), bobX * 0.15 + (ex.roll || 0), 'YXZ');
  }
}

/** Shooting shoves you backwards (away from where you aim). dir = aim direction; amount in m/s. */
PlayerController.prototype.addPush = function (dir, amount) {
  const l = Math.hypot(dir[0], dir[2]); if (l < 1e-6) return;
  this.push[0] -= dir[0] / l * amount; this.push[1] -= dir[2] / l * amount;
  const m = Math.hypot(this.push[0], this.push[1]); if (m > 3.5) { this.push[0] *= 3.5 / m; this.push[1] *= 3.5 / m; }
};

/** A shockwave / explosion shoves you: adds velocity (vx, vy, vz) in m/s. */
PlayerController.prototype.addImpulse = function (v) {
  this.vel[0] += v[0]; this.vel[2] += v[2];
  if (v[1] > 0) { this.vel[1] = Math.max(this.vel[1], v[1]); this.onGround = false; }
};

/** Hook onto `point` (offset a little away from the surface via `normal`): reel in at g.speed until you arrive. */
PlayerController.prototype.startGrapple = function (point, normal, g) {
  const target = [point[0] + normal[0] * 0.9, point[1] + normal[1] * 0.9 + 0.5, point[2] + normal[2] * 0.9];
  const dist = Math.hypot(target[0] - this.pos[0], target[1] - (this.pos[1] + this.height * 0.6), target[2] - this.pos[2]);
  // never hang there longer than the trip should take (plus a little slack), however long maxTime is
  this.grapple = { target, anchor: point, speed: g.speed, left: Math.min(g.maxTime, dist / g.speed * 1.5 + 0.5), age: 0, stall: 0, lastD: Infinity };
};
/** Vortex grenade: reel toward `g` (world point). Within `max` metres you arrive on it, farther away you only travel `max`. */
PlayerController.prototype.startPull = function (g, max, speed) {
  const c = [this.pos[0], this.pos[1] + this.height * 0.6, this.pos[2]], d = Math.hypot(g[0] - c[0], g[1] - c[1], g[2] - c[2]) || 1, m = Math.min(d, max);
  this.grapple = { target: [c[0] + (g[0] - c[0]) / d * m, c[1] + (g[1] - c[1]) / d * m, c[2] + (g[2] - c[2]) / d * m], anchor: null, speed, left: 1.5, age: 0, exact: true };
};
/** Shockwave grenade: get shoved `dist` metres straight away from `from` (horizontally, with a little hop). */
PlayerController.prototype.startShove = function (from, dist, speed) {
  const c = [this.pos[0], this.pos[1] + this.height * 0.6, this.pos[2]];
  let ax = c[0] - from[0], az = c[2] - from[2]; const l = Math.hypot(ax, az);
  if (l < 0.05) { ax = 1; az = 0; } else { ax /= l; az /= l; }
  this.grapple = { target: [c[0] + ax * dist, c[1] + 0.8, c[2] + az * dist], anchor: null, speed, left: 1.5, age: 0, exact: true, stall: 0, lastD: Infinity };
};
PlayerController.prototype.cancelGrapple = function () { this.grapple = null; };

/** One step of the pull. Returns true while still pulling. Jump lets go (and keeps your speed). */
PlayerController.prototype._pull = function (dt, cmd) {
  const g = this.grapple;
  g.age += dt; g.left -= dt; if (g.stall === undefined) { g.stall = 0; g.lastD = Infinity; }
  const cx = this.pos[0], cy = this.pos[1] + this.height * 0.6, cz = this.pos[2];
  const dx = g.target[0] - cx, dy = g.target[1] - cy, dz = g.target[2] - cz, d = Math.hypot(dx, dy, dz);
  const arrive = g.exact ? 0.25 : 1.3;
  if ((cmd.jump && g.age > 0.2 && !g.exact) || g.left <= 0 || d < arrive) {
    const keep = d < arrive ? (g.exact ? 0.1 : 0.35) : 0.8; this.vel[0] *= keep; this.vel[1] *= keep; this.vel[2] *= keep;
    this.grapple = null; return false;
  }
  // Stuck? (sliding along a ramp or an edge without "hitting" it, so no bump is reported): no real progress for 0.25 s = let go
  if (g.lastD - d < g.speed * dt * 0.2) g.stall += dt; else g.stall = Math.max(0, g.stall - dt);
  g.lastD = d;
  if (g.stall > 0.25 && g.age > 0.3) { this.vel[0] *= 0.3; this.vel[1] *= 0.3; this.vel[2] *= 0.3; this.grapple = null; return false; }
  const s = Math.min(g.speed, d / dt);
  this.vel[0] = dx / d * s; this.vel[1] = dy / d * s; this.vel[2] = dz / d * s;
  this.onGround = false;
  return true;
};
