// Balls, obstacles, the crowd and the things that fly about.

import * as T from '../../vendor/three.js';
import { NOISE, shared } from './materials.js';
import { Kit, canvasTex } from './kit.js';
import { surface, paint, glow, ShaderMat } from './surfaces.js';
import { Character, loadModel } from './character.js';
import { Animator } from './anim.js';
import { rng } from '../core/rng.js';

const PI = Math.PI;

// --- balls ----------------------------------------------------------------------
const ballGeo = new T.SphereGeometry(1, 64, 48);
export function makeBall(color, r, holes = true) {
  const c = new T.Color(color), hsl = c.getHSL({}), c2 = new T.Color().setHSL((hsl.h + 0.07) % 1, Math.min(1, hsl.s + 0.1), Math.min(0.85, hsl.l * 0.6 + 0.32));
  const m = new T.MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04, metalness: 0.05 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { b1: { value: c }, b2: { value: c2 }, holes: { value: holes ? 1 : 0 } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; uniform vec3 b1, b2; uniform float holes; float pit; ${NOISE}`)
      .replace('#include <color_fragment>', `{ vec3 p = normalize(vP); vec3 q = p * 1.6; q += 1.4 * vec3(vnoise(q * 1.7), vnoise(q * 1.7 + 5.), vnoise(q * 1.7 + 9.)); float n = vnoise(q * 2.2), f = abs(sin(n * 9. + p.y * 2.));
        vec3 c = mix(b1 * .45, b1, smoothstep(.1, .7, n)); c = mix(c, b2, pow(f, 5.) * .85); c += b2 * smoothstep(.93, 1., vnoise(p * 60.)) * .6; pit = 0.;
        if (holes > .5) { pit = max(max(smoothstep(.135, .125, length(p - normalize(vec3(.16, .95, .26)))), smoothstep(.135, .125, length(p - normalize(vec3(-.16, .95, .26))))), smoothstep(.16, .15, length(p - normalize(vec3(0., .95, -.34))))); }
        else { float e = smoothstep(.03, .02, abs(length(p.xz) - .42)) * step(0., p.y); c = mix(c, vec3(1.), e * .7); }
        diffuseColor.rgb = mix(c, vec3(.01), pit); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 1., pit);')
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>');
  };
  m.customProgramCacheKey = () => 'ball';
  const q = new T.Mesh(ballGeo, m); q.scale.setScalar(r); q.castShadow = q.receiveShadow = true;
  return q;
}

// --- obstacles --------------------------------------------------------------------
const SKIN = {
  crate(k, d) { const w = surface('wood', { c1: '#a87440', c2: '#cf9a5c', k: [0.07, 2], rough: 0.7, dir: 'x' }), e = paint({ roughness: 0.6 }); k.box(w, d.w - 0.02, d.h - 0.02, d.d - 0.02, 0, d.h / 2, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(e, 0.035, d.h, 0.03, x * (d.w / 2 - 0.0175), d.h / 2, z * (d.d / 2 - 0.013), { c: '#7a4a22' }); for (const y of [0.02, d.h - 0.02]) for (const z of [-1, 1]) k.box(e, d.w, 0.035, 0.03, 0, y, z * (d.d / 2 - 0.013), { c: '#7a4a22' }); k.box(e, Math.hypot(d.w, d.h) * 0.86, 0.03, 0.02, 0, d.h / 2, d.d / 2 - 0.004, { c: '#8a5628', r: [0, 0, Math.atan2(d.h, d.w)] }); },
  ice(k, d) { k.box(surface('ice', { c1: '#7cc3e6', c2: '#d8f3ff', rough: 0.12, bump: 0.01 }), d.w, d.h, d.d, 0, d.h / 2, 0, { b: 0.03 }); k.box(surface('snow', { c1: '#dfeefa', c2: '#ffffff', bump: 0.01 }), d.w + 0.01, 0.035, d.d + 0.01, 0, d.h, 0, { b: 0.015 }); },
  rock(k, d) { const m = surface('rock', { c1: '#6f7078', c2: '#a2a3aa', k: [6, 1], bump: 0.012 }); const n = Math.max(1, Math.round(d.w / 0.16)); for (let i = 0; i < n; i++) k.add(m, new T.IcosahedronGeometry(1, 2), -d.w / 2 + (i + 0.5) * (d.w / n), d.h * 0.42, 0, { s: [d.w / n * 0.6, d.h * (0.52 + 0.08 * (i % 2)), d.d * 0.62], r: [0, i, 0] }); },
  shield(k, d) { const i = paint({ metalness: 0.8, roughness: 0.4 }), p = paint({ roughness: 0.6 }), n = Math.max(1, Math.round(d.w / 0.22)), r = Math.min(0.17, (d.w / n) * 0.62); k.box(p, d.w, d.h * 0.6, 0.03, 0, d.h * 0.3, -0.03, { c: '#4a2d16' }); for (let q = 0; q < n; q++) { const x = -d.w / 2 + (q + 0.5) * (d.w / n), c = ['#a3262a', '#1f4f7a', '#e8c25a'][q % 3]; k.cyl(p, r, r, 0.03, x, r + 0.01, 0.01 + 0.02 * (q % 2), { r: [PI / 2, 0, 0], c, n: 30 }); k.torus(i, r, 0.012, x, r + 0.01, 0.01 + 0.02 * (q % 2), { c: '#9aa3ad' }); k.ball(i, r * 0.28, x, r + 0.01, 0.03 + 0.02 * (q % 2), { s: [1, 1, 0.7], c: '#c9ced6' }); k.box(p, r * 1.9, 0.03, 0.006, x, r + 0.01, 0.028 + 0.02 * (q % 2), { c: '#f3e3c0', r: [0, 0, 0.6] }); } },
  gold(k, d) { const g = paint({ metalness: 1, roughness: 0.2 }); k.box(paint({ roughness: 0.3 }), d.w * 0.86, d.h * 0.8, d.d * 0.8, 0, d.h * 0.5, 0, { c: '#8a1c34' }); for (const y of [0.03, d.h - 0.03]) k.box(g, d.w, 0.05, d.d, 0, y, 0, { c: '#ffcf5a' }); for (const x of [-1, 1]) k.cyl(g, 0.018, 0.018, d.h, x * (d.w / 2 - 0.02), d.h / 2, d.d / 2 - 0.02, { c: '#ffcf5a' }); k.ball(g, 0.04, 0, d.h + 0.03, 0, { c: '#ffcf5a' }); },
  tomb(k, d) { const m = surface('stone', { c1: '#59556a', c2: '#7d778f', k: [0.5, 0.5], rough: 0.9, bump: 0.008 }), n = Math.max(1, Math.round(d.w / 0.35)); for (let i = 0; i < n; i++) { const w = d.w / n; k.at(-d.w / 2 + (i + 0.5) * w, 0, 0, 0, () => { k.slab(m, [[-w * 0.46, 0], [w * 0.46, 0], [w * 0.46, d.h * 0.65], [w * 0.34, d.h * 0.88], [0, d.h], [-w * 0.34, d.h * 0.88], [-w * 0.46, d.h * 0.65]], d.d * 0.7, 0, 0, -d.d * 0.35); k.box(glow('#4fe07a', 1.2), 0.02, 0.14, 0.004, 0, d.h * 0.6, d.d * 0.35 + 0.012, { flat: true }); k.box(glow('#4fe07a', 1.2), 0.09, 0.02, 0.004, 0, d.h * 0.63, d.d * 0.35 + 0.012, { flat: true }); }); } },
  plate(k, d) { const c = paint({ roughness: 0.1 }), w = paint({ roughness: 0.2 }); for (let i = 0; i < 5; i++) k.lathe(c, [[0, 0], [d.w * 0.3, 0], [d.w * 0.46, 0.012], [d.w * 0.52, 0.026], [d.w * 0.5, 0.03], [d.w * 0.3, 0.012], [0, 0.01]], 0, i * 0.024, 0, { c: ['#e8364f', '#ffffff', '#2f6fd8', '#ffd23f', '#38b04a'][i] }); k.ball(c, d.w * 0.34, 0, 0.17, 0, { s: [1, 0.55, 0.8], c: '#fffdf4' }); k.ball(w, d.w * 0.4, 0, 0.215, 0, { s: [1.1, 0.35, 0.8], c: '#ff7f50' }); k.box(w, 0.045, 0.13, d.w * 0.62, 0, 0.19, 0, { c: '#14241b', b: 0.02 }); },
};

/** The figure of one obstacle: a Group with update(ob, t, dt). */
export class Obstacle {
  constructor(d, venue) {
    this.g = new T.Group(); this.d = d; this.kick = 0;
    const k = new Kit(), gold = paint({ metalness: 1, roughness: 0.22 }), iron = paint({ metalness: 0.85, roughness: 0.35 });
    this.spin = null;
    if (d.type === 'block' || d.type === 'mover') {
      const f = { ...d, h: d.h || 0.3 }; (SKIN[d.skin] || SKIN.crate)(k, f);
      if (d.type === 'mover') { const u = paint({ roughness: 0.4 }); for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl(u, 0.018, 0.018, 0.015, x * d.w * 0.36, 0.018, z * d.d * 0.36, { r: [0, 0, PI / 2], c: '#222' }); }
    }
    if (d.type === 'bumper') { const r = d.r || 0.09, col = venue === 'moon' ? '#ff8a2a' : venue === 'palace' ? '#8a1c34' : '#e8364f'; k.lathe(paint({ roughness: 0.25 }), [[r * 1.05, 0], [r * 1.1, 0.03], [r * 0.8, 0.05], [r * 0.8, 0.09], [r * 1.02, 0.11], [r, 0.17], [r * 0.7, 0.2], [0, 0.205]], 0, 0, 0, { c: col, n: 32 }); k.torus(glow('#ffe45e', 2), r * 0.86, 0.012, 0, 0.07, 0, { r: [PI / 2, 0, 0] }); k.cyl(gold, r * 0.35, r * 0.4, 0.015, 0, 0.207, 0, { c: '#ffe08a' }); }
    if (d.type === 'spinner') {
      if (venue === 'viking') { k.cyl(surface('wood', { c1: '#5a3419', c2: '#83522a', k: [0.05, 1], dir: 'x' }), 0.018, 0.018, d.w * 0.9, 0, 0.09, 0, { r: [0, 0, PI / 2] }); for (const s of [-1, 1]) k.slab(iron, [[0, -0.02], [0.05, -0.075], [0.075, -0.05], [0.082, 0], [0.075, 0.05], [0.05, 0.075], [0, 0.02]], 0.012, s * (d.w / 2 - 0.05), 0.09, -0.006, { c: '#c4cbd4', bevel: 0.004, r: [0, 0, 0] }); k.cyl(iron, 0.05, 0.06, 0.18, 0, 0.09, 0, { c: '#5f656e' }); k.torus(gold, 0.056, 0.01, 0, 0.12, 0, { r: [PI / 2, 0, 0], c: '#c58f3a' }); }
      else { for (const y of [0.05, 0.12]) k.cyl(gold, 0.014, 0.014, d.w, 0, y, 0, { r: [0, 0, PI / 2], c: '#ffcf5a' }); for (const s of [-1, 1]) k.ball(gold, 0.032, s * d.w / 2, 0.085, 0, { c: '#ffcf5a' }); k.cyl(gold, 0.045, 0.06, 0.2, 0, 0.1, 0, { c: '#ffcf5a' }); k.ball(gold, 0.05, 0, 0.22, 0, { c: '#e8364f' }); }
    }
    if (d.type === 'ramp') {
      const m = venue === 'moon' ? surface('metal', { c1: '#c9cfdd', c2: '#aab2c4', k: [0.2, 0.2], metal: 0.4, rough: 0.4 }) : surface('wood', { c1: '#a87440', c2: '#cf9a5c', k: [0.1, 2] });
      const s = new T.Shape([new T.Vector2(0, 0), new T.Vector2(d.d, 0), new T.Vector2(d.d, d.h)]), g = new T.ExtrudeGeometry(s, { depth: d.w, bevelEnabled: false }); g.rotateY(PI / 2); k.add(m, g, -d.w / 2, 0.001, d.d / 2);
      for (let i = 0; i < 4; i++) { const u = 0.2 + i * 0.2; for (const q of [-1, 1]) k.box(glow('#ff8a2a', 2.2), 0.2, 0.004, 0.035, q * 0.07, d.h * u + 0.006, d.d / 2 - d.d * u, { r: [Math.atan2(d.h, d.d), q * 0.6, 0], flat: true }); }
    }
    if (d.type === 'portal') { this.portals = [this.portal(d.r || 0.17, venue, 0, 0), this.portal(d.r || 0.17, venue, d.toX - d.x, d.toZ - d.z)]; }
    k.build(this.g);
  }

  /** A standing ring (mirror or wormhole) with a whirl in it. */
  portal(r, venue, x, z) {
    const g = new T.Group(); g.position.set(x, 0, z); this.g.add(g);
    const k = new Kit(), R = r * 1.12, y = R * 0.92, haunted = venue === 'haunted', f = paint({ metalness: 1, roughness: 0.25 });
    k.torus(f, R, 0.026, 0, y, 0, { c: haunted ? '#a8812f' : '#c9cfdd', n: 40 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * PI; if (haunted) k.ball(f, 0.022, Math.cos(a) * (R + 0.03), y + Math.sin(a) * (R + 0.03), 0, { c: '#d9b04a', n: 10 }); else k.box(glow(i % 2 ? '#35d6ff' : '#b28bff', 2.6), 0.03, 0.014, 0.05, Math.cos(a) * R, y + Math.sin(a) * R, 0.01, { r: [0, 0, a + PI / 2], flat: true }); }
    k.build(g);
    const m = new ShaderMat({ transparent: true, side: T.DoubleSide, uniforms: { uTime: shared.time, a: { value: new T.Color(haunted ? '#7dff9a' : '#35d6ff') }, b: { value: new T.Color(haunted ? '#2a1a5a' : '#5a2ac0') } }, vertexShader: 'varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec2 v; uniform float uTime; uniform vec3 a, b; ${NOISE} void main(){ float r = length(v), t = atan(v.y, v.x); if (r > 1.) discard; float n = vnoise(vec3(cos(t + r * 5. - uTime * 2.) * 2., sin(t + r * 5. - uTime * 2.) * 2., r * 3. + uTime * .6)); vec3 c = mix(b * .5, a, smoothstep(.35, .8, n)); c += a * smoothstep(.75, 1., r) * 1.6 + vec3(1.) * smoothstep(.2, .0, r) * .5; gl_FragColor = vec4(c, .88); }` });
    const q = new T.Mesh(new T.CircleGeometry(R, 40), m); q.position.y = y; g.add(q);
    return g;
  }

  hit() { this.kick = 1; }
  update(snap, k, dt) {
    this.g.position.set(snap[k], snap[k + 1], snap[k + 2]); this.g.quaternion.set(snap[k + 3], snap[k + 4], snap[k + 5], snap[k + 6]);
    this.kick = Math.max(0, this.kick - dt * 4);
    const s = Math.sin(this.kick * PI) * 0.18;
    this.g.scale.set(1 + s, 1 - s, 1 + s);
  }
}

/** Missan, the cat. */
export class Cat {
  constructor() { this.g = new T.Group(); this.t = 0; this.shock = 0; Character.create('cat', { shells: 12 }).then((c) => { this.ch = c; c.scale.setScalar(1.15); this.g.add(c); }).catch(() => {}); }
  hit() { this.shock = 1.2; }
  update(snap, k, dt) {
    const x = snap[k], moved = this.x === undefined ? 0 : x - this.x; this.x = x;
    if (Math.abs(moved) > 1e-5) this.dir = Math.sign(moved);
    this.g.position.set(x, 0, snap[k + 2]);
    const c = this.ch; if (!c) return;
    this.t += dt; this.shock = Math.max(0, this.shock - dt);
    const want = (this.dir || 1) * PI / 2, b = c.bone, w = this.t * 7, go = Math.min(1, Math.abs(moved) / Math.max(dt, 1e-3) / 0.2);
    c.rotation.y += (want - c.rotation.y) * Math.min(1, dt * 5);
    c.position.y = this.shock > 0.7 ? Math.sin(((1.2 - this.shock) / 0.5) * PI) * 0.35 : 0;
    const L = ['FL', 'BR', 'FR', 'BL'];
    L.forEach((n, i) => { b['leg' + n].rotation.x = Math.sin(w + (i > 1 ? PI : 0)) * 0.5 * go; });
    for (const [i, n] of ['tail1', 'tail2', 'tail3'].entries()) if (b[n]) { b[n].rotation.y = Math.sin(this.t * 2 - i * 0.8) * 0.35; }
    if (b.head) { b.head.rotation.y = Math.sin(this.t * 0.7) * 0.35; }
    const p = (this.pose ||= { lidU: 0, lidL: 0, browU: 0, browT: 0, gx: 0, gy: 0, pupil: 1, dizzy: 0 }); p.lidU = this.shock > 0 ? -1 : 0.25; p.pupil = this.shock > 0 ? 1.9 : 0.9; c.rig.faceOf(p, dt);
  }
}

// --- the crowd: every animal instanced, animated on the graphics card ------------------
const CLIP = { idle: 3.307, clap: 1.933, jump: 1.333, dance: 1.745, slump: 3.14, wave: 2.094, shock: 1.2 };
const NAMES = Object.keys(CLIP), FR = 18;
const vat = new Map();
async function bakeVat(name) {
  const model = await loadModel(name + '.lod'), ch = new Character(model, { shells: 0 }), an = new Animator(ch, 1), nb = ch.bones.length;
  const W = nb * 3, HH = NAMES.length * FR, a = new Float32Array(W * HH * 4);
  NAMES.forEach((n, c) => { for (let f = 0; f < FR; f++) { an.play(n, { fade: 0, at: (f / FR) * CLIP[n] + (n === 'slump' ? 1 : 0) }); an.update(0); ch.updateMatrixWorld(true); ch.skeleton.update(); const m = ch.skeleton.boneMatrices; for (let b = 0; b < nb; b++) for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) a[((c * FR + f) * W + b * 3 + r) * 4 + q] = m[b * 16 + q * 4 + r]; } });
  const t = new T.DataTexture(a, W, HH, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
  ch.dispose();
  return { t, geo: model.geos[0] };
}
function crowdMaterial(tex) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tVat: { value: tex }, uTime: shared.time, uRim: shared.rim });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 skinIndex, skinWeight, iPos, iAnim; uniform sampler2D tVat; uniform float uTime; mat4 gB;
      mat4 bone(int j, int row){ j *= 3; vec4 a = texelFetch(tVat, ivec2(j, row), 0), b = texelFetch(tVat, ivec2(j + 1, row), 0), c = texelFetch(tVat, ivec2(j + 2, row), 0); return transpose(mat4(a, b, c, vec4(0., 0., 0., 1.))); }
      mat4 pose(float clip, float ph){ float f = fract(ph) * ${FR}.; int a = int(f), b = (a + 1) % ${FR}, r = int(clip) * ${FR}; float w = fract(f); mat4 m = mat4(0.); for (int i = 0; i < 4; i++) { float k = skinWeight[i]; if (k > .01) { int j = int(skinIndex[i]); m += k * ((1. - w) * bone(j, r + a) + w * bone(j, r + b)); } } return m; }
      const float LEN[${NAMES.length}] = float[${NAMES.length}](${NAMES.map((n) => CLIP[n].toFixed(3)).join(', ')});`)
      .replace('#include <beginnormal_vertex>', `{ float s = iPos.w; float t0 = iAnim.z, w = smoothstep(0., .35, uTime - t0); mat4 A = pose(iAnim.y, uTime / LEN[int(iAnim.y)] + iAnim.w); if (w < 1.) A = A * w + pose(iAnim.x, uTime / LEN[int(iAnim.x)] + iAnim.w) * (1. - w); float c = cos(s), n = sin(s); gB = mat4(c, 0., -n, 0., 0., 1., 0., 0., n, 0., c, 0., iPos.xyz, 1.) * A; }
      vec3 objectNormal = mat3(gB) * normal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (gB * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim;').replace('#include <opaque_fragment>', '{ float fr = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 3.); outgoingLight += uRim * fr * (.3 + diffuseColor.rgb); }\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'crowd';
  return m;
}

export class Crowd {
  constructor(parent) { this.g = new T.Group(); parent.add(this.g); this.sets = []; this.seq = 0; }

  /** places: [[x, y, z, ry]], share 0..1 of them is taken. */
  async fill(places, share, animals, seed = 1) {
    const seq = ++this.seq; this.clear();
    const r = rng(seed), use = places.filter(() => r() < share * 0.88), by = new Map();
    for (const p of use) { const a = r.pick(animals); if (!by.has(a)) by.set(a, []); by.get(a).push(p); }
    await Promise.all([...by].map(async ([name, list]) => {
      if (!vat.has(name)) vat.set(name, bakeVat(name));
      const { t, geo } = await vat.get(name); if (seq !== this.seq) return;
      const g = new T.InstancedBufferGeometry(); g.index = geo.index; for (const k of ['position', 'normal', 'color', 'skinIndex', 'skinWeight']) g.setAttribute(k, geo.attributes[k]);
      const pos = new Float32Array(list.length * 4), an = new Float32Array(list.length * 4);
      list.forEach(([x, y, z, ry], i) => { pos.set([x + r.range(-0.1, 0.1), y, z + r.range(-0.1, 0.1), ry + r.range(-0.25, 0.25)], i * 4); an.set([0, 0, -9, r()], i * 4); });
      g.setAttribute('iPos', new T.InstancedBufferAttribute(pos, 4)); const ia = new T.InstancedBufferAttribute(an, 4); g.setAttribute('iAnim', ia); g.instanceCount = list.length;
      const m = new T.Mesh(g, crowdMaterial(t)); m.frustumCulled = false; m.receiveShadow = true; this.g.add(m); this.sets.push({ m, ia, n: list.length });
    }));
  }

  /** mood: cheer, clap, sad, gasp, idle */
  mood(kind, dur = 3) {
    const pick = { cheer: ['jump', 'dance', 'wave', 'clap', 'jump'], clap: ['clap', 'clap', 'wave', 'idle'], sad: ['slump', 'slump', 'idle'], gasp: ['shock', 'shock', 'idle'], idle: ['idle'] }[kind], t = shared.time.value;
    for (const s of this.sets) { const a = s.ia.array; for (let i = 0; i < s.n; i++) { a[i * 4] = a[i * 4 + 1]; a[i * 4 + 1] = NAMES.indexOf(pick[Math.floor(Math.random() * pick.length)]); a[i * 4 + 2] = t + Math.random() * 0.45; } s.ia.needsUpdate = true; }
    this.until = kind === 'idle' ? 0 : t + dur;
  }
  update() { if (this.until && shared.time.value > this.until) this.mood('idle'); }
  clear() { for (const s of this.sets) { s.m.removeFromParent(); s.m.geometry.dispose(); s.m.material.dispose(); } this.sets = []; }
}

// --- particles: sparks, splinters, confetti, puffs -----------------------------------------
export class Particles {
  constructor(parent, max = 700, uH) {
    this.max = max; this.i = 0; this.live = new Float32Array(max * 14); // x y z vx vy vz age life size r g b kind spin
    const g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    this.a = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(T.DynamicDrawUsage); this.c = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(T.DynamicDrawUsage); this.k = new T.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(T.DynamicDrawUsage);
    g.setAttribute('iP', this.a); g.setAttribute('iC', this.c); g.setAttribute('iK', this.k);
    const m = new ShaderMat({ transparent: true, depthWrite: false, side: T.DoubleSide, vertexShader: 'attribute vec4 iP, iC; attribute vec2 iK; varying vec4 vC; varying vec2 vUv; varying float vK; void main(){ vUv = uv; vC = iC; vK = iK.x; vec4 p = viewMatrix * vec4(iP.xyz, 1.); vec2 q = position.xy * iP.w; float a = iK.y; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; if (iK.x > .5 && iK.x < 1.5) q.y *= .2 + .8 * abs(cos(a * 1.7)); p.xy += q; gl_Position = projectionMatrix * p; if (iC.a <= 0.) gl_Position = vec4(2., 2., 2., 1.); }',
      fragmentShader: 'varying vec4 vC; varying vec2 vUv; varying float vK; void main(){ vec2 p = vUv * 2. - 1.; float r = length(p), a = 1.; if (vK < .5) a = smoothstep(1., .0, r); else if (vK < 1.5) a = 1.; else if (vK < 2.5) { float t = atan(p.y, p.x); a = smoothstep(.04, -.04, r - (.55 + .4 * cos(t * 5.))); } else a = smoothstep(1., .2, r) * .5; if (a < .02) discard; gl_FragColor = vec4(vC.rgb, vC.a * a); }' });
    this.m = new T.Mesh(g, m); this.m.frustumCulled = false; this.m.renderOrder = 8; parent.add(this.m); this.any = false;
  }
  add(x, y, z, vx, vy, vz, life, size, col, kind = 0) { const o = this.i * 14; this.i = (this.i + 1) % this.max; C.set(col); if (kind === 0) C.multiplyScalar(2.4); this.live.set([x, y, z, vx, vy, vz, 0, life, size, C.r, C.g, C.b, kind, Math.random() * 6], o); this.any = true; }
  /** kind: 0 spark, 1 confetti, 2 star, 3 puff */
  burst(x, y, z, n, { speed = 3, life = 0.7, size = 0.04, colors = ['#fff2b0', '#ffb84a'], kind = 0, up = 1, spread = 0.05 } = {}) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, e = Math.random() * 1.5, s = speed * (0.3 + 0.7 * Math.random()); this.add(x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s * up, Math.sin(a) * Math.cos(e) * s, life * (0.6 + 0.6 * Math.random()), size * (0.6 + 0.8 * Math.random()), colors[i % colors.length], kind); }
  }
  update(dt, g = 9.81) {
    if (!this.any) return; this.any = false; const L = this.live;
    for (let i = 0; i < this.max; i++) {
      const o = i * 14; let al = 0;
      if (L[o + 6] < L[o + 7]) {
        this.any = true; const kind = L[o + 12], drag = kind === 1 ? 2.6 : kind === 3 ? 2.2 : 0.5; L[o + 6] += dt;
        const f = Math.max(0, 1 - drag * dt); L[o + 3] *= f; L[o + 5] *= f; L[o + 4] = L[o + 4] * f - (kind === 1 ? 0.28 : kind === 3 ? -0.02 : 0.7) * g * dt;
        L[o] += L[o + 3] * dt; L[o + 1] += L[o + 4] * dt; L[o + 2] += L[o + 5] * dt; if (L[o + 1] < 0.01 && L[o + 4] < 0) { L[o + 4] *= -0.35; L[o + 1] = 0.01; } L[o + 13] += dt * (kind === 1 ? 7 : 2);
        const u = L[o + 6] / L[o + 7]; al = (1 - u * u) * (kind === 3 ? 0.4 : 1); const s = L[o + 8] * (kind === 3 ? 1 + u * 3 : kind === 0 ? 1 - u * 0.6 : 1);
        this.a.array.set([L[o], L[o + 1], L[o + 2], s], i * 4); this.c.array.set([L[o + 9], L[o + 10], L[o + 11], al], i * 4); this.k.array[i * 2] = kind; this.k.array[i * 2 + 1] = L[o + 13];
      }
      this.c.array[i * 4 + 3] = al;
    }
    this.a.needsUpdate = this.c.needsUpdate = this.k.needsUpdate = true;
  }
}
const C = new T.Color();
export { canvasTex };
