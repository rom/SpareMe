// The motion of a ball on the lane: a sliding sphere whose spin turns into
// hook where the oil ends. Used by the physics world (sim.js), the aiming
// guide and the computer players, so all three agree.

import { LANE, OILS, MU_OIL, MU_DRY } from './specs.js';

const K = 0.4; // inertia factor of a solid sphere
export const MAX_ANGLE = 0.075;
const MAX_SIDE = 24; // rad/s of side rotation at full spin

/** Throw parameters (0..1 power, -1..1 spin) to velocities. */
export function launch(shot, spec) {
  const v = spec.vMin + (spec.vMax - spec.vMin) * shot.power;
  const vx = Math.sin(shot.angle) * v;
  const vz = -Math.cos(shot.angle) * v;
  const side = shot.spin * MAX_SIDE * (0.1085 / spec.r) ** 0.5;
  // half of the forward roll: the ball starts out sliding
  return { x: shot.x, y: spec.r + 0.012, z: -0.05, vx, vy: 0, vz, wx: (vz / spec.r) * 0.45, wy: -side * 0.35, wz: -side };
}

/**
 * The forces on the ball for one venue.
 * o: { gravity, oil, slick, zones, tilt(t), belt, crown, wind }
 */
export class Surface {
  constructor(o = {}) {
    this.g = o.gravity ?? 9.81;
    this.oil = OILS[o.oil] || OILS.house;
    this.slick = o.slick ?? 1; // friction factor (ice: small)
    this.zones = o.zones || [];
    this.tilt = o.tilt || null; // { amp, period, phase }
    this.belt = o.belt || null; // { vx, vz, bands }
    this.crown = o.crown || 0; // > 0 rolls to the gutters, < 0 to the middle
    this.wind = o.wind || 0; // sideways push in the middle of the lane
  }

  tiltAt(t) {
    return this.tilt ? this.tilt.amp * Math.sin((t / this.tilt.period) * Math.PI * 2 + (this.tilt.phase || 0)) : 0;
  }

  mu(x, z) {
    let mu = MU_DRY + (MU_OIL - MU_DRY) * Math.max(0, Math.min(1, this.oil.amount(x / LANE.half, z / LANE.headPin)));
    for (const q of this.zones) {
      if (Math.abs(x - q.x) < q.w / 2 && Math.abs(z - q.z) < q.d / 2 && q.mu !== undefined) mu = q.mu;
    }
    return mu * this.slick;
  }

  beltAt(x, z) {
    const b = this.belt;
    if (!b) return [0, 0];
    // bands of belt that run left and right alternately
    if (b.bands) {
      const i = Math.floor((-z / 18.3) * b.bands);
      if (i < 0 || i >= b.bands) return [0, 0];
      return [i % 2 ? -b.vx : b.vx, b.vz || 0];
    }
    return [b.vx || 0, b.vz || 0];
  }

  /** Extra acceleration besides friction: tilt, crown, wind, boosters. */
  accel(x, z, t, out) {
    let ax = Math.sin(this.tiltAt(t)) * this.g + this.crown * x;
    let az = 0;
    if (this.wind) ax += this.wind * Math.exp(-(((z + 9) / 3) ** 2));
    for (const q of this.zones) {
      if (Math.abs(x - q.x) < q.w / 2 && Math.abs(z - q.z) < q.d / 2) { ax += q.ax || 0; az += q.az || 0; }
    }
    out[0] = ax;
    out[1] = az;
    return out;
  }

  /** Friction of the lane on a touching ball; changes b in place. */
  friction(b, r, dt) {
    const [bx, bz] = this.beltAt(b.x, b.z);
    const sx = b.vx + b.wz * r - bx;
    const sz = b.vz - b.wx * r - bz;
    const slip = Math.hypot(sx, sz);
    if (slip > 1e-5) {
      const dv = Math.min(this.mu(b.x, b.z) * this.g * dt, slip / (1 + 1 / K));
      const fx = (-sx / slip) * dv;
      const fz = (-sz / slip) * dv;
      b.vx += fx;
      b.vz += fz;
      b.wx += -fz / (K * r);
      b.wz += fx / (K * r);
    }
    b.wy *= 1 - 0.25 * dt;
    // rolling resistance
    const v = Math.hypot(b.vx, b.vz);
    if (v > 0.05) { const k = 1 - (0.06 * dt) / v; b.vx *= k; b.vz *= k; b.wx *= k; b.wz *= k; }
  }
}

const acc = [0, 0];
/** Where a throw goes when nothing is in the way: [[x, z, t], ...] */
export function predict(shot, spec, surface, { t0 = 0, dt = 1 / 60, zEnd = LANE.headPin, tMax = 12 } = {}) {
  const b = launch(shot, spec);
  const path = [[b.x, b.z, 0]];
  let gutter = false;
  for (let t = 0; t < tMax && b.z > zEnd; t += dt) {
    if (!gutter) {
      surface.accel(b.x, b.z, t0 + t, acc);
      b.vx += acc[0] * dt;
      b.vz += acc[1] * dt;
      surface.friction(b, spec.r, dt);
      if (Math.abs(b.x) > LANE.half) { gutter = true; b.x = Math.sign(b.x) * (LANE.half + LANE.gutter / 2); b.vx = 0; }
    }
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    if (b.vz > -0.15) break;
    path.push([b.x, b.z, t + dt]);
  }
  path.gutter = gutter;
  path.end = b;
  return path;
}
