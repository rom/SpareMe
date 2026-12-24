// The 3D view: renderer, venue, lane, pins, bowlers, crowd, cameras. It
// shows what the game tells it to and knows nothing about rules.

import * as T from '../../vendor/three.js';
import { LANE, PINS, BALLS } from '../core/specs.js';
import { rng } from '../core/rng.js';
import { VENUES } from './venues.js';
import { Kit, canvasTex } from './kit.js';
import { paint } from './surfaces.js';
import { envMap } from './lights.js';
import { shared } from './materials.js';
import { Lane3D, Mirror, mirrored } from './lane3d.js';
import { PinSet } from './pins.js';
import { makeBall, Obstacle, Cat, Crowd, Particles } from './props.js';
import { feel, react } from './moods.js';
import { Character } from './character.js';
import { Animator, MOODS, RELEASE, APPROACH, walkAt } from './anim.js';

export const QUALITY = {
  low: { dpr: 1, shells: 0, mirror: 0, bloom: false, shadow: 1024, crowd: 0.3, msaa: 0, venueShadow: false, spot: 0 },
  medium: { dpr: 1.25, shells: 9, mirror: 0.35, bloom: true, shadow: 1536, crowd: 0.55, msaa: 2, venueShadow: false, spot: 0 },
  high: { dpr: 1.75, shells: 15, mirror: 0.5, bloom: true, shadow: 2048, crowd: 0.85, msaa: 4, venueShadow: true, spot: 1 },
  ultra: { dpr: 2.5, shells: 24, mirror: 0.75, bloom: true, shadow: 4096, crowd: 1, msaa: 4, venueShadow: true, spot: 1 },
};
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = Array.from({ length: 8 }, () => new T.Vector3());
/** Where the others wait: x, z, turn */
const BENCH = [[-1.72, 0.9, 1.0], [-2.35, 1.9, 1.25], [-2.5, 0.2, 0.9], [1.95, 0.6, -1.1], [2.5, 1.7, -1.3], [-1.6, 3.0, 1.7], [2.9, 0.4, -1.0]];

export class Stage {
  constructor(canvas, { quality = 'high' } = {}) {
    this.canvas = canvas;
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.toneMapping = T.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(42, 1, 0.05, 220);
    this.cp = new T.Vector3(0.4, 1.7, 5); this.ct = new T.Vector3(0, 0.3, -8); this.fov = 42; this.shake = 0; this.stiff = 5;
    this.uH = { value: 900 };
    this.mirror = new Mirror(0.5);
    this.root = new T.Group(); this.scene.add(this.root);
    this.pins = new PinSet(this.scene);
    this.parts = new Particles(this.scene);
    this.obs = [];
    this.people = new Map();
    this.state = { tilt: 0, wind: 0, look: null, sun: null };
    this.mode = 'orbit'; this.t = 0; this.ballSpin = 0;
    this.pinRect = null;
    this.setQuality(quality);
    this.sweepT = -1;
  }

  setQuality(q) {
    this.qname = q; this.q = QUALITY[q];
    this.mirror.size = this.q.mirror || 0.3;
    this.r.shadowMap.needsUpdate = true;
    this.composer = null;
    for (const p of this.people.values()) p.ch.setShells(this.q.shells);
    if (this.sun) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(this.q.shadow / 2, this.q.shadow * 2); }
    this.lane3d?.mat.userData.mirror?.uGloss.value.setZ(this.q.mirror ? 1 : 0);
    this.venueG?.traverse((o) => { if (o.userData.caster) o.castShadow = this.q.venueShadow; });
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight, d = Math.min(this.q.dpr, window.devicePixelRatio || 1) * (this.scaleK || 1);
    this.w = w; this.h = h;
    this.r.setPixelRatio(d); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.uH.value = (h * d) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
    if (this.q.bloom) {
      const rt = new T.WebGLRenderTarget(w * d, h * d, { type: T.HalfFloatType, samples: this.q.msaa });
      this.composer?.dispose();
      const c = (this.composer = new T.EffectComposer(this.r, rt));
      c.setPixelRatio(d); c.setSize(w, h);
      c.addPass(new T.RenderPass(this.scene, this.cam));
      this.bloom = new T.UnrealBloomPass(new T.Vector2(w * d * 0.5, h * d * 0.5), 0.4, 0.55, 1.5);
      this.bloom.strength = this.style?.bloom ?? 0.4;
      c.addPass(this.bloom); c.addPass(new T.OutputPass());
    } else { this.composer?.dispose(); this.composer = null; }
  }

  // --- venue -----------------------------------------------------------------
  load(id, { seed = 1, animals } = {}) {
    if (this.venue === id) { this.audience(animals, seed); return; }
    this.unload();
    this.venue = id;
    const s = (this.style = VENUES[id]), g = (this.venueG = new T.Group()), k = new Kit(), anims = (this.anims = []);
    this.root.add(g);
    this.places = [];
    const v = { add: (o) => g.add(o), anim: (f) => anims.push(f), crowd: this.places, kit: () => new Kit(), uH: this.uH, time: shared.time, screens: (kk, list) => this.screens(kk, g, list) };
    this.v = v;
    s.build(k, v);
    k.build(g);
    g.traverse((o) => { if (o.isMesh && o.castShadow) { o.userData.caster = true; o.castShadow = this.q.venueShadow; } });
    this.lane3d = new Lane3D(g, s, this.mirror);
    this.lane3d.mat.userData.mirror.uGloss.value.z = this.q.mirror ? 1 : 0;
    this.scene.environment = envMap(this.r, s.env); this.scene.environmentIntensity = s.envK;
    this.scene.background = new T.Color(s.fog ? s.fog[0] : '#05060c');
    this.scene.fog = s.fog ? new T.FogExp2(s.fog[0], s.fog[1]) : null;
    const sun = (this.sun = new T.DirectionalLight(s.sun.c, s.sun.k * 0.85));
    sun.position.set(s.sun.p[0], s.sun.p[1], s.sun.p[2] - 7.5); sun.target.position.set(0, 0, -7.5);
    sun.castShadow = true; const sc = sun.shadow.camera; sc.up.set(0, 0, -1); Object.assign(sc, { left: -3.4, right: 3.4, top: 14.5, bottom: -14.5, near: 1, far: 18 });
    sun.shadow.mapSize.set(this.q.shadow / 2, this.q.shadow * 2); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5; sun.shadow.intensity = 0.85;
    g.add(sun, sun.target); this.state.sun = sun;
    const hemi = new T.HemisphereLight(s.env.sky, s.env.ground, 0.5); g.add(hemi);
    for (const [c, i, x, y, z, d] of s.lights) { const l = new T.PointLight(c, i, d, 1.6); l.position.set(x, y, z); g.add(l); }
    const sp = new T.SpotLight('#fff1d6', 15, 7, 0.95, 0.7, 1.4); sp.intensity = s.spotK ?? 6.5; sp.position.set(0, 1.5, -17.66); sp.target.position.set(0, 0.1, -18.7); g.add(sp, sp.target);
    const key = (this.key = new T.SpotLight('#fff3e0', 10, 9, 0.42, 0.8, 1.3)); key.position.set(1.5, 3.2, -3.4); key.target.position.set(-0.6, 0.9, 1.4); g.add(key, key.target); // for the bowlers' faces
    shared.rim.value.set(s.rim).multiplyScalar(0.55);
    if (this.bloom) this.bloom.strength = s.bloom;
    this.audience(animals, seed);
  }

  audience(animals, seed) {
    this.crowd?.clear();
    this.crowd = new Crowd(this.venueG);
    this.crowdReady = this.crowd.fill(this.places, this.q.crowd, animals || ['moose', 'raccoon', 'duck', 'hippo', 'penguin', 'frog', 'bear', 'goat'], seed);
  }

  unload() {
    if (!this.venueG) return;
    this.crowd?.clear();
    this.venueG.traverse((o) => { o.geometry?.dispose(); const m = o.material; if (m?.map) m.map.dispose(); if (m && !m.userData.u && m.isShaderMaterial) m.dispose(); });
    this.scene.environment?.dispose();
    this.sun.shadow.map?.dispose();
    this.venueG.removeFromParent(); this.lane3d.dispose();
    for (const o of this.obs) o.g.removeFromParent(); this.obs = [];
    this.venue = null;
  }

  /** Score screens hanging over the approach. */
  screens(k, g, list) {
    this.screenTex ||= canvasTex(512, 288, (c, w, h) => { c.fillStyle = '#0b1030'; c.fillRect(0, 0, w, h); });
    for (const [x, y, z] of list) { k.box(paint({ roughness: 0.4 }), 1.5, 0.88, 0.07, x, y, z, { c: '#15171f', r: [0.12, 0, 0] }); const m = new T.Mesh(new T.PlaneGeometry(1.42, 0.8), new T.MeshBasicMaterial({ map: this.screenTex, toneMapped: false })); m.position.set(x, y - 0.002, z + 0.04); m.rotation.x = 0.12; g.add(m); k.box(paint({ metalness: 0.8, roughness: 0.4 }), 0.04, 1.4, 0.04, x, y + 1.1, z - 0.05, { c: '#444a58' }); }
  }
  /** Writes something on those screens. */
  screen(draw) { if (!this.screenTex) return; const c = this.screenTex.image.getContext('2d'); draw(c, 512, 288); this.screenTex.needsUpdate = true; }

  // --- lane, pins, ball ----------------------------------------------------------
  /** l: result of makeLane(); pin: pin type */
  setLane(l, pin, bumpers, skin = this.venue) {
    this.l = l; this.pinType = pin;
    this.lane3d.setOil(l.surface, l.setup.slick === 0.12);
    this.lane3d.setup(l.setup, bumpers);
    for (const o of this.obs) o.g.removeFromParent();
    this.obs = l.sim.obstacles.map((d) => { const o = d.type === 'cat' ? new Cat() : new Obstacle(d, this.venue); if (d.type === 'cat') this.scene.add(o.g); else { this.scene.add(o.g); o.g.traverse((m) => { if (m.isMesh && !m.material.isShaderMaterial) m.castShadow = true; }); } return o; });
    const q = l.setup.zones[0] || l.setup.obstacles[0]; this.sabAt = l.setup.insets ? -10 : q ? q.z : -9;
    this.rackPins(skin);
    this.snap = l.sim.snapshot();
    this.place(this.snap);
    this.state.wind = l.wind; shared.wind.value.set(l.wind * 0.55, 0, 0);
  }
  rackPins(skin = this.venue) { this.pins.build(this.pinType, skin, this.l.sim.pins.map((p) => p.d)); this.link(); }
  link() { for (const p of this.pins.list) p.linked = this.l.sim.links.some((x) => x.a === p.i || x.b === p.i); }

  setBall(color, type) {
    const key = color + type; if (this.ballKey === key) return; this.ballKey = key;
    this.ball?.removeFromParent();
    this.ball = makeBall(color, BALLS[type].r, type === 'tenpin'); this.ballR = BALLS[type].r;
    this.scene.add(this.ball);
  }

  /** Puts everything where a snapshot of the simulation says. */
  place(s) {
    this.snap = s;
    if (this.ball && !this.inHand) { this.ball.position.set(s[0], s[1], s[2]); this.ball.quaternion.set(s[3], s[4], s[5], s[6]); this.ball.visible = s[1] > -4; }
    if (this.sweepT < 0) this.pins.place(s);
  }

  // --- people ----------------------------------------------------------------------
  async person(name) {
    if (!this.people.has(name)) {
      const ch = await Character.create(name, { shells: 24 }); ch.setShells(this.q.shells);
      if (this.people.has(name)) { ch.dispose(); return this.people.get(name); }
      const p = { name, ch, an: new Animator(ch, this.people.size * 1.3), h: ch.meta.height || 1.6 };
      this.people.set(name, p); this.scene.add(ch); ch.visible = false;
    }
    return this.people.get(name);
  }
  /** cast: who is there; the first one bowls, the others watch. */
  async setCast(names, active) {
    const seq = (this.castSeq = (this.castSeq || 0) + 1);
    await Promise.all([...new Set(names)].map((n) => this.person(n)));
    if (seq !== this.castSeq) return;
    for (const p of this.people.values()) p.ch.visible = false;
    let i = 0; this.bench = [];
    for (const n of names) { const p = this.people.get(n); p.ch.visible = true; if (n === active) { this.actor = p; continue; } const [x, z, ry] = BENCH[i++ % BENCH.length]; p.ch.position.set(x, 0, z); p.ch.rotation.y = ry; p.an.play('idle'); this.bench.push(p); }
    this.phase = 'hold'; this.actor.an.play('hold', { fade: 0 }); this.inHand = true; this.standAt(this.standX || 0);
  }
  standAt(x) { this.standX = x; }
  phaseHold() { if (this.phase !== 'hold') { this.phase = 'hold'; this.actor.an.play('hold', { fade: 0.3 }); } }
  releaseReached() { return this.phase !== 'throw' || (this.throwT || 0) >= RELEASE; }
  guide(path) { this.lane3d?.aim(path, path ? 1 : 0); }
  showOil(v) { this.oilWant = v; }
  crowdMood(k, s) { this.crowd?.mood(k, s); }
  pinList() { return this.pins.list; }
  pinSpot(i) { const p = this.pins.list[i]; return p && p.g.visible ? this.project(p.g.position.x, p.g.position.y + PINS[this.pinType].profile.at(-1)[0] + 0.08, p.g.position.z) : null; }
  speechSpot(name) { const p = this.people.get(name); return p?.ch.visible ? this.headOf(p, 1.06) : null; }
  throwNow() { this.phase = 'throw'; this.at = 0; this.actor.an.play('throw', { fade: 0.12 }); }
  /** Joy or grief for the bowler. */
  emote(clip) { const p = this.actor; if (!p) return; p.an.play(clip, { fade: 0.25 }); this.phase = 'emote'; this.at = 0; }
  mood(name, kind) { const l = MOODS[name][kind]; return l[Math.floor(Math.random() * l.length)]; }

  // --- the pinsetter ------------------------------------------------------------------
  /** Clears the deck; swap() is called when the fallen pins are gone. up: indices that stay */
  sweep(up, swap, fresh, speed = 1) { return new Promise((done) => { this.sweepT = 0; this.sw = { up: new Set(up), swap, fresh, speed, done, swapped: false }; }); }
  stopSweep() { this.sweepT = -1; if (this.lane3d) { this.lane3d.sweep.position.set(0, 1.5, -17.75); this.lane3d.setter.position.y = 1.6; } }
  updateSweep(dt) {
    const w = this.sw, L = this.lane3d; if (this.sweepT < 0) return;
    const t = (this.sweepT += dt * w.speed), hold = !w.fresh && w.up.size > 0;
    const barY = 1.5 * (1 - sm(0, 0.25, t)) + 1.5 * sm(2.35, 2.6, t), barZ = -17.75 - 2.0 * (sm(0.85, 1.3, t) - sm(1.42, 1.75, t));
    L.sweep.position.set(0, barY, barZ);
    const down = (hold ? sm(0.25, 0.5, t) - sm(0.55, 0.85, t) : 0) + sm(1.75, 2.15, t) - sm(2.25, 2.55, t);
    L.setter.position.y = 1.6 - 1.6 * Math.min(1, down) + (PINS[this.pinType].profile.at(-1)[0] - 0.381);
    if (t > 1.34 && !w.swapped) { w.swapped = true; w.swap(); this.link(); }
    const s = this.snap, lift = w.swapped ? 1.6 * (1 - sm(1.75, 2.15, t)) : hold ? 1.6 * sm(0.55, 0.85, t) : 0;
    this.pins.place(s);
    for (const p of this.pins.list) {
      if (w.swapped) { p.g.position.y += lift; if (t < 1.75) p.g.visible = p.g.visible && lift < 1.59; } else if (hold && w.up.has(p.i)) p.g.position.y += lift;
      else if (!w.fresh || !w.swapped) { const z = Math.min(p.g.position.z, barZ - 0.05); if (z < p.g.position.z) p.g.position.z = z; if (z < LANE.tail) p.g.position.y -= Math.min(0.5, (LANE.tail - z) * 1.2); if (w.fresh && w.up.has(p.i) && barZ < -18) { p.g.rotation.x = -Math.min(1.45, Math.max(0, (p.d.z + LANE.headPin - barZ + 0.05) * 3)); } }
    }
    if (t > 2.6) { this.sweepT = -1; L.sweep.position.y = 1.5; L.setter.position.y = 1.6; this.pins.place(this.snap); w.done(); }
  }

  // --- pins' feelings --------------------------------------------------------------------
  feel(kind, o) { this.smug = feel(this.pins.list, this.l.sim, kind, o) || this.smug; }
  pinEvent(e) {
    react(this.pins.list, e);
    if (e.type === 'obstacle') this.obs[e.ob]?.hit();
    const x = this.parts;
    if (e.type === 'impact') { x.burst(e.x, 0.15, e.z + 0.08, 26 * (0.4 + e.power), { speed: 4 * (0.4 + e.power), life: 0.45, size: 0.035 }); x.burst(e.x, 0.12, e.z + 0.08, 9, { speed: 1.2, life: 0.7, size: 0.09, kind: 3, colors: ['#ffffff'] }); this.kick(0.05 + 0.09 * e.power); }
    else if (e.type === 'ballpin' || (e.type === 'pinpin' && e.power > 0.35)) x.burst(e.x, e.y, e.z, 5, { speed: 2.4 * e.power + 0.6, life: 0.35, size: 0.022 });
    else if (e.type === 'obstacle' || e.type === 'bumper') x.burst(e.x, e.y, e.z, 12, { speed: 2, life: 0.4, size: 0.03, colors: ['#ffffff', '#ffe45e'] });
    else if (e.type === 'gutter') x.burst(e.x, 0, e.z, 10, { speed: 1, life: 0.6, size: 0.07, kind: 3, colors: ['#c9c4b8'] });
    else if (e.type === 'portal') { x.burst(e.x, 0.15, e.z, 24, { speed: 2, life: 0.5, size: 0.03, colors: ['#59e6ff', '#b28bff'] }); x.burst(e.x2, 0.15, e.z2, 24, { speed: 2, life: 0.5, size: 0.03, colors: ['#59e6ff', '#b28bff'] }); }
    else if (e.type === 'ramp') x.burst(e.x, 0.05, e.z, 10, { speed: 1.4, life: 0.4, size: 0.03, colors: ['#ff8a2a'] });
  }
  confetti(n = 220) {
    const c = ['#ff4f7b', '#25c8ff', '#ffd23f', '#7dff6a', '#b28bff', '#ffffff'];
    for (const s of [-1, 1]) this.parts.burst(s * 1.6, 0.6, -1.2, n / 2, { speed: 6.5, life: 3.4, size: 0.055, kind: 1, colors: c, up: 1.25, spread: 0.3 });
    this.parts.burst(0, 1.2, -17.0, n / 3, { speed: 3.5, life: 2.2, size: 0.045, kind: 1, colors: c, spread: 0.8 });
    this.parts.burst(0, 1.0, -17.0, 16, { speed: 2.5, life: 1.2, size: 0.16, kind: 2, colors: ['#ffe45e', '#ffffff'], spread: 0.6 });
  }
  kick(a) { this.shake = Math.min(0.22, this.shake + a * (this.calm ? 0.2 : 1)); }

  // --- cameras ---------------------------------------------------------------------------
  /** mode: orbit, aim, throw, follow, pins, back, top, front, celebrate, crowd, bench, film */
  view(mode, { cut = false, stiff } = {}) { this.mode = mode; this.modeT = 0; this.stiff = stiff || { aim: 5, throw: 5, follow: 7, pins: 5, celebrate: 4 }[mode] || 4; if (cut) this.cut = true; this.vr = Math.random() < 0.5 ? -1 : 1; }
  pose(p, t) {
    const b = this.ball?.position || V[7].set(0, 0, 0), tall = this.w < this.h, k = tall ? 1.35 : 1, a = this.actor, ax = a ? a.ch.position.x : 0, az = a ? a.ch.position.z : 3, h = a ? a.h : 1.5, mt = this.modeT;
    let fov = 40;
    switch (this.mode) {
      case 'aim': p.set(this.standX * 0.5 + (tall ? 0.34 : 0.8), tall ? 2.3 : 1.95, tall ? 6.6 : 6.4); t.set(this.standX * 0.45, tall ? 0.6 : 0.62, -7); fov = tall ? 52 : 34; break;
      case 'throw': p.set(ax + 0.75, 1.55, az + 3.0); t.set(ax * 0.5 + 0.12, 0.5, az - 6); fov = tall ? 56 : 42; break;
      case 'follow': { const z = Math.max(-14.9, b.z + 2.5); p.set(b.x * 0.55 + 0.28, 0.62 + 0.15 * sm(-8, -15, b.z), z); t.set(b.x * 0.5, 0.12, Math.max(-18.8, b.z - 3.5)); fov = tall ? 54 : 42; break; }
      case 'pins': p.set(0.42 * this.vr, 0.52, -15.95 + (tall ? 0.7 : 0)); t.set(0, 0.17, -18.75); fov = tall ? 52 : 36; break;
      case 'back': p.set(0.5 * this.vr, 0.55, -20.35); t.set(0, 0.12, -17.7); fov = tall ? 72 : 54; break;
      case 'top': p.set(0.02, 1.95, -18.35); t.set(0, 0, -18.75); fov = tall ? 58 : 46; break;
      case 'low': p.set(-0.55 * this.vr, 0.1, -17.15); t.set(0.05, 0.2, -18.9); fov = tall ? 66 : 50; break;
      case 'last': { const q = this.smug?.g.position || V[7].set(0, 0, -18.5), H = PINS[this.pinType || 'tenpin'].face; p.set(q.x + 0.16 * this.vr, H + 0.03, q.z + 0.85 * k); t.set(q.x, H * 0.72, q.z); fov = 32; break; }
      case 'celebrate': p.set(ax + 0.95 * this.vr + Math.sin(mt * 0.4) * 0.2, h * 0.62, az - (tall ? 3.6 : 3.0)); t.set(ax, h * 0.56, az); fov = tall ? 42 : 36; break;
      case 'face': p.set(ax + 0.35 * this.vr, h * 0.86, az - 1.5); t.set(ax, h * 0.78, az); fov = 34; break;
      case 'bench': { const q = this.bench?.[0]?.ch.position || V[7].set(-1.7, 0, 1), H = this.bench?.[0]?.h || 1.5; p.set(q.x + 1.5, H * 0.75, q.z + 1.7); t.set(q.x, H * 0.62, q.z); fov = tall ? 48 : 36; break; }
      case 'tour': { const u = sm(0, 2.4, mt); p.set(0.5 - 0.3 * u, 1.5 - 0.5 * u, -2 - 11.5 * u); t.set(0, 0.1, -9 - 9.5 * u); fov = tall ? 58 : 44; break; }
      case 'sab': { const o = this.sabAt ?? -11; p.set(0.9 * this.vr, 0.85, o + 2.4); t.set(0, 0.05, o); fov = tall ? 56 : 42; break; }
      case 'crowd': p.set(-this.vr * 0.4, 1.35, -5 - mt * 0.4); t.set(this.vr * 3.6, 1.1, -8 - mt * 0.3); fov = tall ? 60 : 44; break;
      case 'orbit': { const a2 = Math.sin(t0(this) * 0.12) * 0.55; p.set(Math.sin(a2) * 5.2 + 0.4, 1.7 + 0.35 * Math.sin(t0(this) * 0.17), Math.cos(a2) * 5.6); t.set(-0.1, 0.85, -3.5); fov = tall ? 58 : 44; break; }
      case 'film': if (this.film) { fov = this.film(mt, p, t) || 38; if (tall) fov *= 1.35; } break;
      default: break;
    }
    return fov;
  }

  /** dt: real time, gt: game time (slower during slow motion) */
  update(dt, gt = dt) {
    this.t += dt; this.modeT = (this.modeT || 0) + dt;
    shared.time.value += gt * 0.999;
    const s = this.state, sim = this.l?.sim;
    if (sim) s.tilt = sim.surface.tiltAt(sim.time);
    s.look = this.ball?.position; s.calm = this.calm;
    if (this.lane3d) { this.oilNow = damp(this.oilNow || 0, this.oilWant || 0, 5, dt); this.lane3d.showOil(this.oilNow); }
    for (const f of this.anims || []) f(shared.time.value, gt, s);
    // the bowler and the ball
    const a = this.actor;
    if (a) {
      const hold = this.phase === 'hold';
      this.at = (this.at || 0) + gt;
      const z0 = 0.42 + APPROACH, z = hold ? z0 : z0 - walkAt(this.phase === 'throw' || this.phase === 'watch' ? this.throwT ?? this.at : 9);
      if (this.phase === 'throw') { this.throwT = this.at; if (this.at > RELEASE + 0.75) { this.phase = 'watch'; a.an.play('watch', { fade: 0.5 }); } }
      if (hold) this.throwT = 0;
      const wx = this.standX - (a.ch.meta.arm || 0.24);
      if (!this.freeActor) { a.ch.position.set(hold ? damp(a.ch.position.x, wx, 9, dt) : wx, 0, z); if (hold && Math.abs(a.ch.position.x - wx) > 1.2) a.ch.position.x = wx; a.ch.rotation.y = Math.PI + (this.phase === 'emote' ? 0.18 * this.vr * sm(0, 0.4, this.at) : 0); }
    }
    for (const p of this.people.values()) if (p.ch.visible) {
      if (p !== a && this.ball && !p.free) { V[0].copy(this.ball.position).sub(p.ch.position); const yaw = Math.atan2(V[0].x, V[0].z) - p.ch.rotation.y; p.an.look = { x: Math.max(-1, Math.min(1, Math.atan2(Math.sin(yaw), Math.cos(yaw)))), y: 0 }; }
      p.an.update(gt);
    }
    if (this.inHand && a && this.ball) this.carry(a);
    this.updateSweep(gt);
    this.obs.forEach((o, i) => o.update(this.snap, 7 * (1 + sim.pins.length + i), gt));
    this.pins.update(gt, this.ball?.visible ? this.ball.position : this.cam.position);
    this.parts.update(gt, sim ? sim.surface.g : 9.8);
    this.crowd?.update();
    // camera
    const fov = this.pose(V[1], V[2]), k = this.cut ? 1e9 : this.stiff;
    this.cut = false;
    for (const c of ['x', 'y', 'z']) { this.cp[c] = damp(this.cp[c], V[1][c], k, dt); this.ct[c] = damp(this.ct[c], V[2][c], k * 1.2, dt); }
    this.fov = damp(this.fov, fov, k, dt);
    this.shake = Math.max(0, this.shake - dt * 0.35);
    const q = this.shake * this.shake * 6, T0 = this.t * 40;
    this.cam.position.set(this.cp.x + Math.sin(T0) * q, this.cp.y + Math.sin(T0 * 1.3 + 1) * q, this.cp.z);
    this.cam.up.set(Math.sin((s.tilt || 0) * 2.2), 1, 0);
    this.cam.lookAt(this.ct);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); this.uH.value = (this.h * this.r.getPixelRatio()) / (2 * Math.tan((this.fov * Math.PI) / 360)); }
  }

  carry(p) {
    const b = p.ch.bone; p.ch.updateMatrixWorld(true);
    b.handR.getWorldPosition(V[3]); b.farmR.getWorldPosition(V[4]); b.handL.getWorldPosition(V[5]);
    const two = this.phase === 'hold' ? 1 : 1 - sm(0.3, 0.6, this.throwT || 0), r = this.ballR;
    V[6].copy(V[3]).sub(V[4]).normalize().multiplyScalar(r * 0.75).add(V[3]); V[6].y -= r * 0.25;
    V[5].add(V[3]).multiplyScalar(0.5); V[5].y += r * 0.72; V[5].z -= r * 0.25;
    this.ball.visible = true;
    this.ball.position.lerpVectors(V[6], V[5], two);
    if (this.ball.position.y < r) this.ball.position.y = r;
    this.ball.rotation.set(0.4, 0, 0);
  }

  /** Projects a point to CSS pixels; null when behind the camera. */
  project(x, y, z) { V[0].set(x, y, z).project(this.cam); return V[0].z > 1 ? null : [((V[0].x + 1) / 2) * this.w, ((1 - V[0].y) / 2) * this.h]; }
  headOf(p, up = 1.08) { const q = p.ch.position; return this.project(q.x, p.h * up, q.z); }

  render() {
    const r = this.r, sh = this.shift || 0;
    if (sh) this.cam.setViewOffset(this.w, this.h, -sh * this.w, 0, this.w, this.h); else if (this.cam.view?.enabled) this.cam.clearViewOffset();
    if (this.q.mirror && this.lane3d) {
      const hide = []; for (const p of this.people.values()) for (const m of p.ch.meshes) if (m.userData.fur && m.visible) { m.visible = false; hide.push(m); }
      const lv = this.lane3d.lane.visible; this.lane3d.lane.visible = false;
      this.cam.updateMatrixWorld(); this.mirror.render(r, this.scene, this.cam, this.w * r.getPixelRatio(), this.h * r.getPixelRatio());
      this.lane3d.lane.visible = lv; for (const m of hide) m.visible = true;
    }
    if (this.composer) this.composer.render(); else r.render(this.scene, this.cam);
    if (this.pinRect && this.lane3d) this.pinCam();
  }
  /** A small picture of the pins in a corner of the screen. */
  pinCam() {
    const { x, y, w, h } = this.pinRect, c = (this.pc ||= new T.PerspectiveCamera(30, 1, 0.05, 30)), r = this.r;
    c.aspect = w / h; c.position.set(0, 0.42, -16.5); c.lookAt(0, 0.15, -18.7); c.updateProjectionMatrix();
    const g = this.lane3d.mat.userData.mirror?.uGloss.value, z = g?.z, sh = r.shadowMap.autoUpdate; if (g) g.z = 0; r.shadowMap.autoUpdate = false;
    r.setScissorTest(true); r.setScissor(x, this.h - y - h, w, h); r.setViewport(x, this.h - y - h, w, h);
    r.render(this.scene, c);
    r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h); r.shadowMap.autoUpdate = sh; if (g) g.z = z;
  }
}
const t0 = (s) => s.t;
export { rng, mirrored };
