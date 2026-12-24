// The computer players: they work out a throw with the same ball model as
// the aiming guide, then their hands shake according to their skill.

import { predict, MAX_ANGLE } from './ball.js';
import { LANE, BALLS, PINS } from './specs.js';

/** x of the ball when it reaches z. */
export function xAt(path, z) {
  for (let i = 1; i < path.length; i++) if (path[i][1] <= z) { const [x0, z0] = path[i - 1], [x1, z1] = path[i]; return x0 + ((x1 - x0) * (z0 - z)) / (z0 - z1 || 1); }
  return null;
}

/** The angle that brings the ball to tx at tz, or null. */
export function aimAt(spec, surface, shot, tx, tz, t0 = 0) {
  let best = null, err = 9;
  let lo = -MAX_ANGLE, hi = MAX_ANGLE;
  for (let i = 0; i < 15; i++) {
    const angle = (lo + hi) / 2, p = predict({ ...shot, angle }, spec, surface, { t0, dt: 1 / 40, zEnd: tz });
    const x = p.gutter ? Math.sign(p.end.x) * 0.7 : xAt(p, tz);
    if (x === null) break;
    if (!p.gutter && Math.abs(x - tx) < err) { err = Math.abs(x - tx); best = angle; }
    if (x < tx) lo = angle; else hi = angle;
  }
  return err < 0.05 ? best : null;
}

/** Pins that a ball rolling straight to x would touch, weighted by order. */
function value(pins, x, r, w) {
  let v = 0;
  for (const p of pins) { const d = Math.abs(p.x - x); if (d < r) v += w(p) * (1 - 0.35 * (d / r) ** 2); }
  return v;
}

/** The place to aim at for a set of standing pins ({ x, z, value }). */
export function target(pins, ballR, pinR, { full, low, side = 1 }) {
  if (!pins.length) return { x: 0, z: LANE.headPin };
  const front = Math.max(...pins.map((p) => p.z)), R = ballR + pinR;
  if (low) { // graze the loneliest pin at the edge
    const edge = pins.reduce((a, b) => (Math.abs(b.x) > Math.abs(a.x) + 1e-6 || (Math.abs(b.x) > Math.abs(a.x) - 1e-6 && b.x * side > a.x * side) ? b : a));
    return { x: Math.max(-LANE.half + 0.03, Math.min(LANE.half - 0.03, edge.x + Math.sign(edge.x || side) * R * 0.45)), z: edge.z };
  }
  if (full) return { x: side * (ballR * 0.62), z: front + R * 0.8, pocket: true };
  let best = 0, bv = -1;
  for (let x = -LANE.half + 0.02; x <= LANE.half - 0.02; x += 0.01) {
    const v = value(pins, x, R, (p) => 1 + 0.25 * (p.z - front) + (p.value || 0) * 0.02) - Math.abs(x) * 0.01;
    if (v > bv + 1e-9) { bv = v; best = x; }
  }
  // the middle of the stretch that is as good
  let hi = best; while (value(pins, hi + 0.01, R, (p) => 1 + 0.25 * (p.z - front) + (p.value || 0) * 0.02) > bv - 0.12 && hi < LANE.half) hi += 0.01;
  return { x: (best + hi) / 2, z: front + 0.05 };
}

/**
 * Decides a throw. o: { pinType, surface, pins [{x, z, value}], full, low,
 * skill 0..1, stats [power, control, spin], rand, t0, obstacles }
 */
export function think(o) {
  const spec = BALLS[o.pinType], pinR = Math.max(...PINS[o.pinType].profile.map((p) => p[1])), { rand, skill } = o;
  const [pw, ct, sp] = o.stats || [3, 3, 3];
  const small = spec.r < 0.09, wob = 1 - skill;
  const side = 1;
  const t = target(o.pins, spec.r, pinR, { full: o.full, low: o.low, side });
  const spinny = o.full && !o.low && !small ? -(0.18 + 0.09 * sp) : 0; // hooks from right to left into the pocket
  const base = { power: o.low ? 0.18 : o.full ? 0.5 + pw * 0.05 : 0.5 + pw * 0.03, spin: spinny };
  let shot = null;
  for (const x of o.full && !o.low ? [0.22, 0.3, 0.12, 0, -0.12, 0.4] : [Math.max(-0.35, Math.min(0.35, -t.x * 0.7)), 0, 0.3, -0.3, 0.15, -0.15]) {
    const a = aimAt(spec, o.surface, { ...base, x }, t.x, t.z, o.t0);
    if (a !== null && Math.abs(a) < MAX_ANGLE * 0.98 && clear(spec, o.surface, { ...base, x, angle: a }, o.obstacles, o.t0)) { shot = { ...base, x, angle: a }; break; }
  }
  shot ||= { ...base, x: 0, angle: aimAt(spec, o.surface, { ...base, x: 0 }, t.x, t.z, o.t0) ?? t.x / 18, spin: base.spin };
  // hands: everybody is a little off, the unskilled a lot
  const k = 1.25 - ct * 0.09, e = (0.0016 + 0.04 * wob ** 1.35) * k;
  shot.angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, shot.angle + rand.gauss() * e));
  shot.power = Math.max(0, Math.min(1, shot.power + rand.gauss() * (0.012 + 0.1 * wob) * k));
  shot.spin = Math.max(-1, Math.min(1, shot.spin + rand.gauss() * (0.012 + 0.16 * wob) * k));
  return shot;
}

/** Does a throw pass the things that stand on the lane? */
export function clear(spec, surface, shot, obstacles, t0 = 0) {
  if (!obstacles?.length) return true;
  const path = predict(shot, spec, surface, { t0, dt: 1 / 40 });
  return obstacles.every((o) => { const x = xAt(path, o.z); if (x === null) return true; return Math.abs(x - (o.x ?? 0)) > (o.w ? o.w / 2 : o.type === 'cat' ? 0.16 : o.r || 0.1) + spec.r + 0.02 || o.type === 'ramp' || o.type === 'portal'; });
}
