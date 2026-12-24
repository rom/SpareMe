// The throw. Two ways that can be mixed freely:
//   swipe    drag sideways to step along the foul line, flick up to bowl:
//            direction = aim, speed = power, a curved flick = spin
//   presses  aim, power, spin: one press (key, button, tap) stops each meter

import { predict, MAX_ANGLE } from './core/ball.js';
import { LANE } from './core/specs.js';
import { aimAt, target, clear } from './core/ai.js';
import * as settings from './settings.js';
import { isHeld, pad } from './input.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SWING = 0.036; // how far the aiming arrow swings, in radians
export const REACH = LANE.half - 0.07; // how far to the side one may stand

export class Controls {
  constructor(canvas, hud) {
    this.hud = hud;
    this.phase = 'off';
    this.points = [];
    this.listen(canvas);
  }

  listen(canvas) {
    const at = (e) => ({ x: e.clientX, y: e.clientY, t: performance.now() });
    canvas.addEventListener('pointerdown', (e) => {
      if (this.phase === 'off' || (e.pointerType === 'mouse' && e.button !== 0)) return;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
      this.id = e.pointerId; this.points = [at(e)]; this.kind = null; this.x0 = this.x;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id || this.phase === 'off') return;
      const p = at(e), a = this.points[0], dx = p.x - a.x, dy = p.y - a.y;
      this.points.push(p);
      if (!this.kind && Math.hypot(dx, dy) > 12) this.kind = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'walk' : 'swing';
      if (this.kind === 'walk' && (this.phase === 'aim')) this.x = clamp(this.x0 + (dx / Math.min(innerWidth, innerHeight * 1.2)) * 1.6, -REACH, REACH);
      // a flick may start with a wobble
      if (this.kind === 'walk' && dy < -70 && -dy > Math.abs(dx)) this.kind = 'swing';
      if (this.kind === 'swing') this.swipe = this.read();
    });
    const up = (e) => {
      if (e.pointerId !== this.id) return;
      this.id = null; this.points.push(at(e));
      if (this.phase === 'off') return;
      const s = this.kind === 'swing' ? this.read() : null;
      this.swipe = null;
      if (s) this.finish(s);
      else if (!this.kind && e.type === 'pointerup') this.press();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }

  /** The shot that the current swipe amounts to, or null while too short. */
  read() {
    const P = this.points, a = P[0], b = P.at(-1), dx = b.x - a.x, dy = a.y - b.y, len = Math.hypot(dx, dy);
    if (dy < 36 || len < 40) return null;
    // speed of the last fifth of a second, in screen heights per second
    let i = P.length - 1; while (i > 0 && b.t - P[i].t < 200) i--;
    const v = Math.hypot(b.x - P[i].x, b.y - P[i].y) / innerHeight / Math.max(0.03, (b.t - P[i].t) / 1000);
    let dev = 0;
    for (const p of P) { const d = ((p.x - a.x) * dy + (p.y - a.y) * dx) / len; if (Math.abs(d) > Math.abs(dev)) dev = d; }
    const bow = dev / len;
    return { angle: clamp(Math.atan2(dx, dy) * 0.15, -MAX_ANGLE, MAX_ANGLE), power: clamp((v - 0.35) / 3, 0.06, 1), spin: Math.abs(bow) < 0.035 ? 0 : clamp(-(bow - Math.sign(bow) * 0.035) * 6.5, -1, 1) };
  }

  /**
   * Waits for the player's throw. c: { spec, surface, sim, diff, stats,
   * pins, full, low, obstacles }. Resolves { x, angle, power, spin }.
   */
  get(c) {
    this.c = c; this.phase = 'aim'; this.t = 0; this.x ??= 0; this.swipe = null; this.id = null;
    this.speed = c.diff.sweep * settings.get().meterSpeed * (1.18 - 0.06 * c.stats[1]);
    this.shot = { x: this.x, angle: 0, power: 0.55, spin: 0 };
    this.hud.meters('aim');
    return new Promise((done) => { this.done = done; });
  }
  cancel() { this.phase = 'off'; this.done = null; this.hud.meters(null); }
  undo() { if (this.phase === 'power' || this.phase === 'spin') { this.phase = 'aim'; this.t = 0; this.hud.meters('aim'); return true; } return false; }

  press() {
    if (this.phase === 'off') return false;
    if (this.phase === 'aim') { this.phase = 'power'; this.t = 0; }
    else if (this.phase === 'power') { this.phase = 'spin'; this.t = 0; }
    else { this.finish(this.shot); return true; }
    this.hud.meters(this.phase); this.onStep?.(this.phase);
    return true;
  }

  finish(s) {
    const c = this.c, done = this.done;
    if (!done) return;
    const shot = { x: this.x, angle: s.angle, power: s.power, spin: clamp(s.spin * (0.64 + 0.12 * c.stats[2]), -1, 1) };
    if (c.diff.help > 0 && c.pins.length) { // a friendly nudge towards the pins
      const goal = target(c.pins, c.spec.r, c.pinR, { full: c.full, low: c.low, side: shot.spin > 0.05 ? -1 : 1 });
      const ideal = aimAt(c.spec, c.surface, shot, goal.x, goal.z, c.sim.time + c.delay);
      if (ideal !== null && clear(c.spec, c.surface, { ...shot, angle: ideal }, c.obstacles, c.sim.time + c.delay)) shot.angle += (ideal - shot.angle) * c.diff.help;
    }
    this.phase = 'off'; this.done = null; this.hud.meters(null);
    done(shot);
  }

  /** Runs the meters; returns the path to draw as a guide. */
  update(dt) {
    if (this.phase === 'off') return null;
    this.t += dt;
    if (this.phase === 'aim') {
      const m = (isHeld('right') ? 1 : 0) - (isHeld('left') ? 1 : 0) + pad.move;
      this.x = clamp(this.x + clamp(m, -1, 1) * dt * 0.42, -REACH, REACH);
    }
    const s = this.swipe || this.shot, w = this.t * this.speed;
    s.x = this.x;
    if (!this.swipe && this.kind !== 'swing') {
      if (this.phase === 'aim') s.angle = SWING * Math.sin(w * 1.9);
      if (this.phase === 'power') { const u = (w * 0.62) % 2; s.power = u < 1 ? u : 2 - u; }
      if (this.phase === 'spin') s.spin = Math.sin(w * 2.1);
      if (this.phase === 'aim') { s.power = 0.55; s.spin = 0; }
      if (this.phase === 'power') s.spin = 0;
    }
    this.hud.setMeters(s, this.phase, SWING);
    const g = settings.get().guide, share = g === 'full' ? 1 : g === 'off' ? 0 : this.c.diff.guide;
    if (!share) return null;
    const path = predict({ ...s, spin: s.spin * (0.64 + 0.12 * this.c.stats[2]) }, this.c.spec, this.c.surface, { t0: this.c.sim.time + this.c.delay, dt: 1 / 30 });
    const n = Math.max(3, Math.ceil(path.length * share));
    return path.slice(0, n);
  }
}
