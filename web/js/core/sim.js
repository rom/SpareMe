// The physics world of one lane: Rapier rigid bodies for pins, ball and
// obstacles, our own sliding friction for the ball (ball.js), and the pins'
// personalities. No DOM and no rendering, so tests and the level solver run
// the same code in Node.

import { LANE, PINS, BALLS, RACKS } from './specs.js';
import { launch } from './ball.js';
import { rng } from './rng.js';

export const DT = 1 / 240;
// friction and bounce of the pins, bounce of the ball
export const TUNE = { f: 0.15, e: 0.7, b: 0.1, sub: 3 };
const POOL = { x: 0, y: -8, z: -30 }; // where removed bodies rest

const upY = (q) => 1 - 2 * (q.x * q.x + q.z * q.z);

/** Convex hull points of a stretch of a pin profile. */
function hull(profile, y0, y1, sides) {
  const pts = [];
  const rAt = (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [a, ra] = profile[i - 1];
      const [b, rb] = profile[i];
      if (y <= b) return ra + ((rb - ra) * (y - a)) / (b - a || 1);
    }
    return 0;
  };
  const ys = [y0, ...profile.map((p) => p[0]).filter((y) => y > y0 && y < y1), y1];
  for (const y of ys) {
    const r = rAt(y);
    if (r < 0.002) pts.push(0, y, 0);
    else for (let i = 0; i < sides; i++) { const a = (i / sides) * Math.PI * 2; pts.push(Math.cos(a) * r, y, Math.sin(a) * r); }
  }
  return new Float32Array(pts);
}

export class Sim {
  /**
   * o: { pin, ball, rack: [{x, z, trait, mate, mass, scale}], surface, seed,
   *      bumpers, obstacles, insets, pinFriction, deadwood }
   * Rack positions are relative to the head pin.
   */
  constructor(RAPIER, o) {
    this.R = RAPIER;
    this.o = o;
    this.pinSpec = PINS[o.pin || 'tenpin'];
    this.ballSpec = { ...BALLS[o.ball || o.pin || 'tenpin'], ...(o.ballOverride || {}) };
    this.surface = o.surface;
    this.rand = rng(o.seed ?? 1);
    this.time = 0; // since the lane opened: drives tilt and movers
    this.acc = 0;
    this.events = [];
    this.state = 'idle';
    this.build();
  }

  static rack(type, traits) {
    return RACKS[type].map(([x, z], i) => ({ x, z, ...(traits?.[i] || {}) }));
  }

  build() {
    const { R, surface, o } = this;
    const w = (this.world = new R.World({ x: 0, y: -surface.g, z: 0 }));
    w.timestep = DT;
    w.numSolverIterations = 6;
    this.queue = new R.EventQueue(true);
    this.names = new Map(); // collider handle -> what it is

    const fr = o.pinFriction ?? 0.3;
    const box = (name, x0, x1, y0, y1, z0, z1, opt = {}) => {
      const d = R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)
        .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(opt.f ?? fr).setRestitution(opt.e ?? 0.25);
      if (opt.only) d.setCollisionGroups((8 << 16) | opt.only);
      const c = w.createCollider(d);
      this.names.set(c.handle, name);
      return c;
    };
    const H = LANE.half, G = LANE.gutter, end = LANE.tail;
    const ins = o.insets || {}; // moved gutters: { left, right, z0, z1 }
    const l = ins.left || 0, r = ins.right || 0, z0 = ins.z0 ?? -5, z1 = ins.z1 ?? -12;
    const deck = -17.8; // the pins get a small slab of their own: contacts on a 20 m box are too coarse for them
    // and the ball a floor without a seam: a small one would trip on it
    for (const only of [1, 2]) {
      const g = { only }, z = only === 1 ? end : deck;
      box('lane', -H + l, H - r, -0.5, 0, z, 1, g);
      if (l) { box('lane', -H, -H + l, -0.5, 0, z0, 1, g); box('lane', -H, -H + l, -0.5, 0, z, z1, g); }
      if (r) { box('lane', H - r, H, -0.5, 0, z0, 1, g); box('lane', H - r, H, -0.5, 0, z, z1, g); }
    }
    box('lane', -H, H, -0.2, 0, end, deck, { only: 2 });
    for (const s of [-1, 1]) {
      const inner = l || r ? H - 0.3 : H;
      const a = s * inner, b = s * (H + G);
      box('gutter', Math.min(a, b), Math.max(a, b), -0.5, -LANE.gutterDepth, end, 1, { f: 0.1 });
      const k = s * (H + G), k2 = s * (H + G + 0.3);
      box('wall', Math.min(k, k2), Math.max(k, k2), -0.5, 0.03, -17.7, 1, { e: 0.1, f: 0.1 });
      box('side', Math.min(k, k2), Math.max(k, k2), 0.03, 1.6, -17.7, 1, { e: 0.1, f: 0.05 });
      box('kickback', Math.min(k, k2), Math.max(k, k2), -0.8, 2, LANE.pitEnd, -17.7, { e: 0.38, f: 0.25 });
      if (o.bumpers) box('bumper', s > 0 ? H : -H - 0.04, s > 0 ? H + 0.04 : -H, -0.13, 0.13, -17.6, -0.3, { e: 0.55, f: 0 });
    }
    box('pit', -1.2, 1.2, -0.9, -0.4, LANE.pitEnd - 0.5, end, { f: 0.9, e: 0 });
    box('curtain', -1.2, 1.2, -0.9, 2, LANE.pitEnd - 0.4, LANE.pitEnd, { f: 0.9, e: 0 });
    box('hood', -1.2, 1.2, 1.7, 2, LANE.pitEnd, -17.7, { e: 0.1 });

    // ball
    const bs = this.ballSpec;
    this.ball = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(POOL.x, POOL.y, POOL.z).setCcdEnabled(true).setCanSleep(false));
    const bc = w.createCollider(R.ColliderDesc.ball(bs.r).setMass(bs.mass).setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Multiply)
      .setRestitution(TUNE.b).setCollisionGroups((1 << 16) | 0xffff).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), this.ball);
    this.names.set(bc.handle, 'ball');
    this.ball.setEnabled(false);

    // pins
    this.lower ||= [hull(this.pinSpec.profile, 0, this.pinSpec.neck, 16), hull(this.pinSpec.profile, this.pinSpec.neck, this.pinSpec.profile.at(-1)[0], 14)];
    this.pins = [];
    this.setRack(o.rack || Sim.rack('tenpin'));
    this.buildObstacles(o.obstacles || []);
  }

  dispose() { this.world.free(); this.queue.free(); }

  setRack(rack) {
    const { R, world: w, pinSpec: ps } = this;
    for (const p of this.pins) w.removeRigidBody(p.body);
    const h = ps.profile.at(-1)[0];
    const rmax = Math.max(...ps.profile.map((p) => p[1]));
    this.pins = rack.map((d, i) => {
      const m = ps.mass * (d.mass || 1);
      const ix = (m * h * h) / 13;
      const iy = m * rmax * rmax * 0.36;
      const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(d.x, 0.0005 + (d.y || 0), LANE.headPin + d.z)
        .setAdditionalMassProperties(m, { x: 0, y: ps.com, z: 0 }, { x: ix, y: iy, z: ix }, { x: 0, y: 0, z: 0, w: 1 })
        .setAngularDamping(0.25).setCcdEnabled(false).setCanSleep(true).setSleeping(true));
      for (const pts of this.lower) {
        const c = w.createCollider(R.ColliderDesc.convexHull(pts).setDensity(0).setFriction(this.o.pinFriction ?? TUNE.f).setRestitution(TUNE.e).setCollisionGroups((2 << 16) | 0xffff)
          .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), body);
        this.names.set(c.handle, i);
      }
      return { i, body, home: { x: d.x, y: d.y || 0, z: LANE.headPin + d.z }, trait: d.trait || null, mate: d.mate ?? null, special: d.special || null,
        down: false, gone: false, antic: null, hit: false, touched: false, rest: { x: d.x, y: 0.0005 + (d.y || 0), z: LANE.headPin + d.z }, d };
    });
    this.links = [];
    for (const p of this.pins) {
      if (p.trait !== 'hands' || p.mate === null || p.mate < p.i) continue;
      const q = this.pins[p.mate];
      const len = Math.hypot(p.home.x - q.home.x, p.home.z - q.home.z) * 1.04;
      const y = ps.com * 1.35;
      const j = w.createImpulseJoint(R.JointData.rope(len, { x: 0, y, z: 0 }, { x: 0, y, z: 0 }), p.body, q.body, true);
      this.links.push({ a: p.i, b: q.i, j });
    }
  }

  buildObstacles(list) {
    const { R, world: w } = this;
    this.obstacles = list.map((d, i) => {
      const ob = { ...d, i, x0: d.x, z0: d.z, yaw: (d.yaw || 0) * (Math.PI / 180), hits: 0 };
      const moving = d.type === 'mover' || d.type === 'spinner' || d.type === 'cat';
      const rot = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
      let c = null;
      if (d.type === 'block' || d.type === 'mover') c = R.ColliderDesc.cuboid(d.w / 2, (d.h || 0.3) / 2, d.d / 2).setTranslation(0, (d.h || 0.3) / 2, 0).setRestitution(0.35);
      if (d.type === 'bumper') c = R.ColliderDesc.cylinder(0.15, d.r || 0.1).setTranslation(0, 0.15, 0).setRestitution(1.25).setRestitutionCombineRule(R.CoefficientCombineRule.Max);
      if (d.type === 'spinner') c = R.ColliderDesc.cuboid(d.w / 2, 0.06, 0.03).setTranslation(0, 0.09, 0).setRestitution(0.4);
      if (d.type === 'cat') c = R.ColliderDesc.capsule(0.06, 0.1).setTranslation(0, 0.15, 0).setRestitution(0.6);
      if (c) {
        const desc = (moving ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed()).setTranslation(d.x, 0, d.z).setRotation(rot(ob.yaw));
        ob.body = w.createRigidBody(desc);
        const col = w.createCollider(c.setFriction(0.2).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), ob.body);
        this.names.set(col.handle, 'ob' + i);
      }
      return ob;
    });
  }

  moveObstacles() {
    for (const ob of this.obstacles) {
      if (!ob.body) continue;
      if (ob.type === 'mover' || ob.type === 'cat') {
        const ph = ((this.time / (ob.period || 4)) + (ob.phase || 0)) * Math.PI * 2;
        const s = ob.type === 'cat' ? Math.asin(Math.sin(ph)) / (Math.PI / 2) : Math.sin(ph);
        ob.dir = Math.cos(ph) >= 0 ? 1 : -1;
        ob.x = ob.x0 + s * (ob.amp ?? 0.35);
        ob.body.setNextKinematicTranslation({ x: ob.x, y: 0, z: ob.z });
      } else if (ob.type === 'spinner') {
        ob.yaw = (ob.speed || 1.5) * this.time;
        ob.body.setNextKinematicRotation({ x: 0, y: Math.sin(ob.yaw / 2), z: 0, w: Math.cos(ob.yaw / 2) });
      }
    }
  }

  roll(shot) {
    const b = launch(shot, this.ballSpec);
    this.shot = shot;
    this.ball.setEnabled(true);
    this.ball.setLinearDamping(0);
    this.ball.setAngularDamping(0);
    this.ball.setTranslation({ x: b.x, y: b.y, z: b.z }, true);
    this.ball.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.ball.setLinvel({ x: b.vx, y: 0, z: b.vz }, true);
    this.ball.setAngvel({ x: b.wx, y: b.wy, z: b.wz }, true);
    this.state = 'rolling';
    this.rollTime = 0;
    this.quiet = 0;
    this.inGutter = false;
    this.ballGone = false;
    this.stuck = 0;
    this.firstHit = 0;
    this.portalLock = 0;
    this.before = this.standing();
    for (const ob of this.obstacles) ob.used = false;
    for (const p of this.pins) { p.antic = null; p.hit = false; p.anticDone = false; }
    this.events.push({ type: 'roll', x: b.x, y: 0, z: 0, power: shot.power });
  }

  /** Advances the world by dt seconds of game time. */
  step(dt) {
    this.acc = Math.min(this.acc + dt, 0.12);
    while (this.acc >= DT) { this.tick(); this.acc -= DT; }
  }

  tick() {
    this.time += DT;
    this.moveObstacles();
    const s = this.surface;
    const a = s.tilt ? s.tiltAt(this.time) : 0;
    if (s.tilt) this.world.gravity = { x: Math.sin(a) * s.g, y: -Math.cos(a) * s.g, z: 0 };
    if (this.state === 'rolling') { this.rollTime += DT; this.ballForces(); this.antics(); }
    // the crash happens in a few milliseconds: look closer while it does
    const fine = this.state === 'rolling' && !this.ballGone && this.ball.translation().z < LANE.headPin + 0.5 && (!this.firstHit || this.rollTime < this.firstHit + 0.6);
    const n = fine ? TUNE.sub : 1;
    this.world.timestep = DT / n;
    for (let i = 1; i < n; i++) { this.world.step(this.queue); this.drain(); }
    this.world.step(this.queue);
    // a pin that nothing has touched stands still, whatever rounding errors say
    for (const p of this.pins) {
      if (p.touched || p.antic || p.gone || p.wood || p.body.isSleeping()) continue;
      p.body.setTranslation(p.rest, false);
      p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    }
    this.drain();
    if (this.state === 'rolling') this.checkDone();
  }

  drain() {
    this.queue.drainCollisionEvents((h1, h2, started) => { if (started) this.contact(this.names.get(h1), this.names.get(h2)); });
  }

  ballForces() {
    if (this.ballGone) return;
    const body = this.ball, r = this.ballSpec.r;
    const p = body.translation(), v = body.linvel(), w = body.angvel();
    if (p.z < LANE.tail + 0.05) {
      if (!this.inPit) { this.inPit = true; body.setLinearDamping(2.5); body.setAngularDamping(3); }
      return;
    }
    this.inPit = false;
    const b = { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z };
    if (p.y < r - 0.03 && !this.inGutter && Math.abs(p.x) > LANE.half - 0.32) {
      this.inGutter = true;
      if (!this.firstHit) this.events.push({ type: 'gutter', x: p.x, y: p.y, z: p.z, power: 0.6 });
    }
    const grounded = p.y < r + 0.012 && p.y > r - 0.02;
    const e = this.surface.accel(p.x, p.z, this.time, [0, 0]);
    // the world's gravity already contains the tilt
    if (this.surface.tilt) e[0] -= Math.sin(this.surface.tiltAt(this.time)) * this.surface.g;
    if (grounded) {
      b.vx += e[0] * DT;
      b.vz += e[1] * DT;
      this.surface.friction(b, r, DT);
      // a lane this smooth does not make a rolling ball hop
      if (b.vy > 0 && b.vy < 0.25 && !this.firstHit) b.vy = 0;
    } else if (this.inGutter) {
      if (b.vz > -2.5) b.vz -= 1.5 * DT; // gutters slope to the pit
      b.wx += (b.vz / r - b.wx) * 0.02;
    }
    for (const ob of this.obstacles) {
      if (ob.type === 'ramp' && Math.abs(p.x - ob.x) < ob.w / 2) { // an exact slope: no bump where it starts
        const u = (ob.z + ob.d / 2 - p.z) / ob.d;
        if (u >= 0 && u <= 1 && p.y <= r + ob.h * u + 0.01) {
          body.setTranslation({ x: p.x, y: r + ob.h * u + 0.001, z: p.z }, true);
          b.vy = (-b.vz * ob.h) / ob.d;
          if (!ob.used) { ob.used = true; this.events.push({ type: 'ramp', x: p.x, y: 0.1, z: p.z, power: 0.6 }); }
        }
      }
      if (ob.type !== 'portal' || this.portalLock > this.rollTime) continue;
      if (Math.hypot(p.x - ob.x, p.z - ob.z) < (ob.r || 0.17)) {
        body.setTranslation({ x: ob.toX, y: r + 0.004 + (ob.toY || 0), z: ob.toZ }, true);
        if (ob.turn) {
          const c = Math.cos(ob.turn * Math.PI / 180), n = Math.sin(ob.turn * Math.PI / 180);
          [b.vx, b.vz] = [b.vx * c - b.vz * n, b.vx * n + b.vz * c];
          [b.wx, b.wz] = [b.wx * c - b.wz * n, b.wx * n + b.wz * c];
        }
        this.portalLock = this.rollTime + 0.3;
        this.events.push({ type: 'portal', x: p.x, y: 0.1, z: p.z, x2: ob.toX, z2: ob.toZ, power: 0.7 });
      }
    }
    body.setLinvel({ x: b.vx, y: b.vy, z: b.vz }, true);
    body.setAngvel({ x: b.wx, y: b.wy, z: b.wz }, true);
  }

  // Pins with personality. Each acts once per throw, when the ball is near.
  antics() {
    if (this.ballGone) return;
    const scary = !this.inGutter;
    const b = this.ball.translation(), v = this.ball.linvel();
    for (const p of this.pins) {
      if (p.down || p.gone) continue;
      const t = p.body.translation(), q = p.body.rotation();
      if (p.antic) {
        const a = p.antic;
        a.t += DT;
        if (p.hit || upY(q) < 0.97 || a.t > a.dur) { if (!p.hit && upY(q) >= 0.97) p.body.setLinvel({ x: 0, y: p.body.linvel().y, z: 0 }, true); p.antic = null; continue; }
        if (a.vx !== undefined) {
          p.body.setLinvel({ x: a.vx, y: p.body.linvel().y, z: a.vz }, true);
          p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
        continue;
      }
      if (!scary || !p.trait || p.anticDone || p.hit || p.trait === 'hands' || p.trait === 'brave') continue;
      const dz = b.z - t.z;
      const eta = v.z < -0.5 ? dz / -v.z : 9;
      if (dz < 0.1 || eta > 0.42) continue;
      p.anticDone = true;
      const away = Math.sign(t.x - b.x) || 1;
      if (p.trait === 'duck') {
        if (Math.abs(t.x - b.x - v.x * eta) > 0.22) continue; // not aimed at me
        const room = Math.abs(t.x + away * 0.2) < LANE.half - 0.05 ? away : -away;
        p.body.setLinvel({ x: 0, y: Math.min(0.9, this.surface.g * 0.1), z: 0 }, true);
        p.touched = true;
        p.antic = { kind: 'duck', t: 0, dur: 0.24, vx: room * 0.95, vz: 0 };
      } else if (p.trait === 'run') {
        const dir = Math.abs(t.x + away * 0.45) < LANE.half - 0.05 ? away : -away;
        p.touched = true;
        p.antic = { kind: 'run', t: 0, dur: 0.7, vx: dir * 0.62, vz: -0.1 };
      } else if (p.trait === 'faint') {
        const a = this.rand.range(-0.7, 0.7);
        p.body.setAngvel({ x: -3.6 * Math.cos(a), y: 0, z: 3.6 * Math.sin(a) }, true);
        p.touched = true;
        p.antic = { kind: 'faint', t: 0, dur: 1.2 };
      }
      this.events.push({ type: 'antic', kind: p.trait, pin: p.i, x: t.x, y: 0.3, z: t.z, power: 0.5 });
    }
  }

  contact(a, b) {
    if (a === undefined || b === undefined) return;
    if (typeof a !== 'number' && typeof b === 'number') [a, b] = [b, a];
    if (typeof a === 'number') {
      const p = this.pins[a];
      const t = p.body.translation(), v = p.body.linvel();
      let sp = Math.hypot(v.x, v.y, v.z);
      if (typeof b === 'number') {
        p.touched = this.pins[b].touched = true;
        const u = this.pins[b].body.linvel();
        sp = Math.max(sp, Math.hypot(u.x, u.y, u.z));
        if (sp > 0.6) { p.hit = true; this.pins[b].hit = true; }
        if (sp > 0.35) this.events.push({ type: 'pinpin', x: t.x, y: t.y + 0.2, z: t.z, power: Math.min(1, sp / 7), a, b });
      } else if (b === 'ball') {
        p.hit = p.touched = true;
        const u = this.ball.linvel();
        const power = Math.min(1, Math.hypot(u.x, u.z) / 9);
        if (!this.firstHit) { this.firstHit = this.rollTime; this.events.push({ type: 'impact', x: t.x, y: 0.15, z: t.z, power }); }
        this.events.push({ type: 'ballpin', x: t.x, y: 0.15, z: t.z, power, pin: a });
      } else if (sp > 1.4) this.events.push({ type: 'pinwall', x: t.x, y: t.y, z: t.z, power: Math.min(1, sp / 8), surface: b });
      return;
    }
    const other = a === 'ball' ? b : a;
    if (a !== 'ball' && b !== 'ball') return;
    const p = this.ball.translation();
    if (String(other).startsWith('ob')) {
      const ob = this.obstacles[+other.slice(2)];
      ob.hits++;
      this.events.push({ type: 'obstacle', kind: ob.type, ob: ob.i, x: p.x, y: 0.12, z: p.z, power: 0.7 });
    } else if (other === 'bumper') this.events.push({ type: 'bumper', x: p.x, y: 0.1, z: p.z, power: 0.5 });
    else if (other === 'curtain') this.events.push({ type: 'curtain', x: p.x, y: 0.1, z: p.z, power: 0.7 });
  }

  isUp(p) {
    if (p.gone) return false;
    const t = p.body.translation();
    if (t.y < -0.03 + Math.min(0, p.home.y) || Math.abs(t.x) > LANE.half + 0.05 || t.z < LANE.tail - 0.02) return false;
    return upY(p.body.rotation()) > 0.9;
  }

  /** Indices of the pins that stand. */
  standing() { return this.pins.filter((p) => !p.down && this.isUp(p)).map((p) => p.i); }

  checkDone() {
    const b = this.ball.translation(), v = this.ball.linvel();
    const sp = Math.hypot(v.x, v.y, v.z);
    if (!this.ballGone) {
      if (b.y < -2 || Math.abs(b.x) > 3) this.ballGone = true;
      if (b.z < LANE.tail && (sp < 0.4 || this.rollTime > 25)) this.ballGone = true;
      this.stuck = b.z > LANE.tail && sp < 0.12 ? this.stuck + DT : 0;
      if (this.stuck > 1.2 || (b.z > 0.6 && v.z >= 0)) { this.ballGone = true; this.events.push({ type: 'stuck', x: b.x, y: 0.2, z: b.z, power: 0.4 }); }
      if (this.rollTime > 22) this.ballGone = true;
    }
    let moving = false;
    for (const p of this.pins) {
      if (p.gone) continue;
      if (p.antic) { moving = true; break; }
      if (p.body.isSleeping()) continue;
      const t = p.body.translation();
      if (t.y < -0.2) continue; // in the pit or a gutter: no longer matters
      const u = p.body.linvel(), w = p.body.angvel();
      if (Math.hypot(u.x, u.y, u.z) > 0.06 || Math.hypot(w.x, w.y, w.z) > 0.5) { moving = true; break; }
    }
    this.quiet = moving ? 0 : this.quiet + DT;
    if ((this.ballGone && this.quiet > 0.35) || this.rollTime > 30 || (this.ballGone && this.firstHit && this.rollTime > this.firstHit + (this.surface.g < 5 ? 14 : 8))) {
      this.state = 'done';
      this.ball.setEnabled(false);
      this.ball.setTranslation(POOL, true);
    }
  }

  /** The result of the last throw: which pins it knocked down. */
  result() {
    const up = new Set(this.standing());
    const knocked = this.before.filter((i) => !up.has(i));
    return { knocked, left: [...up], gutter: this.inGutter && !this.firstHit, hit: !!this.firstHit };
  }

  /** The pinsetter: sweeps the fallen, puts the standing back on their feet. */
  sweep({ deadwood = false } = {}) {
    const up = new Set(this.standing());
    for (const l of this.links) if (!up.has(l.a) || !up.has(l.b)) { if (l.j) { this.world.removeImpulseJoint(l.j, true); l.j = null; } }
    for (const p of this.pins) {
      if (p.gone) continue;
      if (up.has(p.i)) {
        const t = p.body.translation();
        p.rest = { x: t.x, y: p.home.y + 0.0005, z: t.z };
        p.touched = false;
        p.body.setTranslation(p.rest, true);
        p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      } else {
        p.down = true;
        const t = p.body.translation();
        if (deadwood && t.y > -0.05 && Math.abs(t.x) < LANE.half && t.z > LANE.tail) p.wood = true; // stays where it fell
        else { p.gone = true; p.body.setTranslation({ x: POOL.x + p.i, y: POOL.y, z: POOL.z }, false); p.body.setEnabled(false); }
      }
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      if (!p.gone) p.body.sleep(); // stands like a rock until something touches it
    }
    this.links = this.links.filter((l) => l.j);
    this.state = 'idle';
  }

  /** Transforms of everything that moves, for drawing and for replays. */
  snapshot(out) {
    const n = 7 * (this.pins.length + 1 + this.obstacles.length);
    const a = out && out.length === n ? out : new Float32Array(n);
    let k = 0;
    const put = (body) => {
      const t = body.translation(), q = body.rotation();
      a[k++] = t.x; a[k++] = t.y; a[k++] = t.z; a[k++] = q.x; a[k++] = q.y; a[k++] = q.z; a[k++] = q.w;
    };
    put(this.ball);
    for (const p of this.pins) put(p.body);
    for (const ob of this.obstacles) { if (ob.body) put(ob.body); else { a[k] = ob.x; a[k + 2] = ob.z; a[k + 6] = 1; k += 7; } }
    return a;
  }

  /** Runs a throw to its end at once (tests, solver). */
  play(shot, maxT = 32) {
    this.roll(shot);
    for (let t = 0; this.state === 'rolling' && t < maxT; t += DT) this.tick();
    return this.result();
  }
}
