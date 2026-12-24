// Pins with personality: a lathe body with a painted, animated face, rubber
// arms and legs that trail behind it, and a hat that suits the venue.

import * as T from '../../vendor/three.js';
import { PINS } from '../core/specs.js';
import { eyeMaterial, NOISE, shared } from './materials.js';
import { paint, glass } from './surfaces.js';
import { Kit } from './kit.js';

export const SKINS = {
  classic: { base: '#fbf7ef', line: '#d8162f', iris: '#3a7bd5', limb: '#23262e', shoe: '#d8162f', id: 0 },
  ship: { base: '#fbf9f2', line: '#17408b', iris: '#2f8fd8', limb: '#17408b', shoe: '#1b2540', hat: 'sailor', id: 0 },
  ice: { base: '#dff3ff', line: '#5fb8ea', iris: '#1c83c9', limb: '#2b5f8c', shoe: '#e8534a', hat: 'beanie', id: 1 },
  moon: { base: '#d9dde8', line: '#ff8a2a', iris: '#8a5cf0', limb: '#8d93a8', shoe: '#e9ecf5', hat: 'antenna', id: 2, metal: 0.55 },
  viking: { base: '#d59a5a', line: '#5a2d14', iris: '#3f8f4a', limb: '#5a2d14', shoe: '#6b4423', hat: 'horns', id: 3, rough: 0.55 },
  sushi: { base: '#fffdf6', line: '#12261c', iris: '#c0392b', limb: '#2a2a2a', shoe: '#c0392b', hat: 'nigiri', id: 4, rough: 0.5 },
  haunted: { base: '#cfe6cf', line: '#5b2a86', iris: '#9be84a', limb: '#3a2a4c', shoe: '#2a1f38', hat: 'witch', id: 5 },
  palace: { base: '#fff6e2', line: '#c9962c', iris: '#a0722a', limb: '#7a1530', shoe: '#c9962c', hat: 'wig', id: 6 },
};

const profileR = (p, y) => { for (let i = 1; i < p.length; i++) if (y <= p[i][0]) { const [a, ra] = p[i - 1], [b, rb] = p[i]; return ra + ((rb - ra) * (y - a)) / (b - a || 1); } return 0; };

const bodies = new Map();
function bodyGeo(type) {
  if (!bodies.has(type)) {
    const p = PINS[type].profile, h = p.at(-1)[0];
    const c = new T.CatmullRomCurve3(p.map(([y, r]) => new T.Vector3(r, y, 0)), false, 'centripetal');
    const pts = [new T.Vector2(0.0001, 0.0005), ...c.getPoints(64).map((v) => new T.Vector2(Math.max(0.0001, v.x), Math.min(h, v.y)))];
    bodies.set(type, new T.LatheGeometry(pts, 40));
  }
  return bodies.get(type);
}

function bodyMaterial(skin, spec, special) {
  const gold = special === 'gold';
  const m = new T.MeshPhysicalMaterial({ color: gold ? '#ffc83a' : skin.base, roughness: gold ? 0.2 : skin.rough ?? 0.3, metalness: gold ? 1 : skin.metal ?? 0, clearcoat: gold ? 0.3 : skin.rough ? 0.3 : 0.9, clearcoatRoughness: 0.12 });
  const s0 = spec.stripes[0], s1 = spec.stripes[1] || spec.stripes[0];
  const u = { line: { value: new T.Color(gold ? '#b3122e' : special === 'friend' ? '#ff7a1a' : skin.line) }, bands: { value: new T.Vector4(s0[0], s0[1], s1[0], s1[1]) }, skin: { value: gold ? 9 : skin.id }, top: { value: spec.profile.at(-1)[0] } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uTime: shared.time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; uniform vec3 line; uniform vec4 bands; uniform int skin; uniform float top, uTime; float vein; ${NOISE}
      float bnd(float y, vec2 b){ float a = fwidth(y) + 1e-5; return smoothstep(b.x - a, b.x + a, y) * (1. - smoothstep(b.y - a, b.y + a, y)); }`)
      .replace('#include <color_fragment>', `{ vec3 c = diffuseColor.rgb; float a = atan(vP.x, vP.z), n = vnoise(vP * 40.); vein = 0.;
        if (skin == 3) { float g = vnoise(vec3(vP.x * 160., vP.y * 14., vP.z * 160.)); c *= .62 + .6 * g; }
        else if (skin == 4) { vec3 q = vP * vec3(150., 90., 150.); vec3 r = h33(floor(q)); float g = length(fract(q) - .5 - (r - .5) * .4); c *= .8 + .25 * smoothstep(.62, .2, g); }
        else if (skin == 1) c = mix(c, vec3(.55, .8, 1.), vnoise(vP * 25.) * .35);
        else if (skin == 2) c *= .85 + .2 * step(.5, fract(vP.y * 18.)) * step(.93, fract(a * 1.9098));
        else if (skin == 6) { float v = abs(vnoise(vP * 22.) - .5); c = mix(c, vec3(.75, .62, .4), smoothstep(.05, .0, v) * .4); }
        else c *= .97 + .05 * n;
        float b = max(bnd(vP.y, bands.xy), bnd(vP.y, bands.zw));
        if (skin == 4) b = bnd(vP.y, vec2(top * .2, top * .46));
        if (skin == 5) { float v = abs(vnoise(vP * vec3(38., 26., 38.)) - .5) + abs(vnoise(vP * 90.) - .5) * .25; vein = smoothstep(.055, .02, v) * smoothstep(top * .62, top * .3, vP.y); c = mix(c, line * .5, vein); }
        c = mix(c, line * (skin == 4 ? .8 + .5 * n : 1.), b);
        if (skin < 3 || skin == 6) { float sc = smoothstep(.66, .8, vnoise(vP * vec3(30., 90., 30.))) * smoothstep(top * .5, top * .2, vP.y); c = mix(c, c * .62, sc * .5); } // years of hard work
        diffuseColor.rgb = c; }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vein * vec3(.25, 1.2, .3) * (.5 + .4 * sin(uTime * 2.));');
  };
  m.customProgramCacheKey = () => 'pinbody';
  return m;
}

// --- the painted part of the face: brows, cheeks and mouth on a curved patch --
function facePatch(spec) {
  const n = 20, m = 20, y0 = spec.face - spec.faceR * 1.75, y1 = Math.min(spec.profile.at(-1)[0] - 0.004, spec.face + spec.faceR * 0.98), A = 1.12;
  const pos = [], uv = [], idx = [], nor = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const a = (i / n - 0.5) * 2 * A, y = y0 + (y1 - y0) * (j / m), r = profileR(spec.profile, y) + 0.0009;
    pos.push(Math.sin(a) * r, y, Math.cos(a) * r); nor.push(Math.sin(a), 0, Math.cos(a));
    uv.push((a * spec.faceR) / spec.faceR, (y - spec.face) / spec.faceR);
    if (i < n && j < m) { const k = j * (n + 1) + i; idx.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
function faceMaterial() {
  const m = new T.MeshStandardMaterial({ roughness: 0.4, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 });
  const u = (m.userData.u = { smile: { value: 0.5 }, open: { value: 0 }, wide: { value: 1 }, wob: { value: 0 }, brow: { value: new T.Vector2() }, blush: { value: 0.5 }, skew: { value: 0 } });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uTime: shared.time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vF; uniform float smile, open, wide, wob, blush, skew, uTime; uniform vec2 brow;')
      .replace('#include <color_fragment>', `{ vec4 o = vec4(0.); vec2 p = vF; float w = fwidth(p.y) + 1e-4;
        for (int i = 0; i < 2; i++) { float s = i == 0 ? -1. : 1.; // brows, cheeks
          vec2 q = p - vec2(.5 * s, .62 + brow.x * .2 + (i == 0 ? skew * .22 : 0.)); float yy = q.y - q.x * s * -brow.y * .55 + q.x * q.x * .9; float th = .075 * (1. - pow(abs(q.x) / .34, 2.));
          float k = smoothstep(w, -w, abs(yy) - th) * step(abs(q.x), .34); o = mix(o, vec4(.07, .05, .06, 1.), k);
          float c = smoothstep(.26, .05, length(p - vec2(.72 * s, -.36))); o = mix(o, vec4(1., .32, .35, 1.), c * blush * .6 * (1. - o.a)); }
        vec2 q = p - vec2(skew * .12, -.72); float W = .46 * wide; float x = q.x / W; float c = smile * .3 * (x * x - .35) + wob * .05 * sin(x * 13. + uTime * 22.) + skew * .12 * x;
        float in1 = max(0., 1. - x * x); float up = c + .05 * open, lo = c - open * .62 * sqrt(in1) - .035 * in1; up += .035 * in1;
        float inside = min(up - q.y, q.y - lo); float mask = step(abs(x), 1.); float lip = smoothstep(-.05 - w, -.05 + w, inside) * mask;
        vec3 col = vec3(.09, .03, .04); if (open > .12) { col = vec3(.28, .02, .05); float teeth = smoothstep(-w, w, .15 - (up - q.y)) * smoothstep(-w, w, inside); col = mix(col, vec3(1.), teeth); float tg = smoothstep(w, -w, length((q - vec2(.02, lo + .02)) / vec2(W * .6, .2 * open + .02)) - 1.); col = mix(col, vec3(.95, .36, .42), tg * (1. - teeth)); float e = smoothstep(.0, .035, inside); col = mix(vec3(.09, .03, .04), col, e); }
        o = mix(o, vec4(col, 1.), lip); if (o.a < .02) discard; diffuseColor = vec4(o.rgb, o.a); }`);
  };
  m.customProgramCacheKey = () => 'pinface';
  return m;
}

// --- arms and legs -------------------------------------------------------------
const SEG = 8, RAD = 7;
function piece(build) { const k = new Kit(), g = new T.Group(); build(k, paint()); k.build(g); return g.children[0].geometry; }
let GLOVE, SHOE;
const pieces = () => {
  GLOVE ||= piece((k, m) => { k.ball(m, 0.0125, 0, 0.012, 0, { s: [1, 1.05, 0.72], n: 12 }); k.torus(m, 0.0085, 0.0034, 0, 0.001, 0, { r: [Math.PI / 2, 0, 0], n: 12 });
    for (const [x, a] of [[-0.008, 0.28], [0, 0], [0.008, -0.28]]) k.ball(m, 0.0052, x * 1.25, 0.026, 0, { s: [1, 1.7, 1], r: [0, 0, a], n: 9 }); k.ball(m, 0.005, 0.0145, 0.012, 0.002, { s: [1, 1.7, 1], r: [0, 0, -0.9], n: 9 }); });
  SHOE ||= piece((k, m) => { k.ball(m, 0.0135, 0, 0.0085, 0.009, { s: [1, 0.72, 1.6], c: '#ffffff', n: 12 }); k.ball(m, 0.0142, 0, 0.0035, 0.009, { s: [1.02, 0.28, 1.62], c: '#222222', n: 12 }); k.cyl(m, 0.0078, 0.009, 0.01, 0, 0.0165, -0.002, { n: 10 }); });
};

class Limbs {
  constructor(skin, k) {
    pieces();
    this.k = k;
    const tube = (SEG + 1) * RAD, ng = GLOVE.attributes.position.count, ns = SHOE.attributes.position.count;
    const nv = 4 * tube + 2 * ng + 2 * ns;
    this.g = new T.BufferGeometry();
    this.p = new Float32Array(nv * 3); this.n = new Float32Array(nv * 3);
    const col = new Float32Array(nv * 3), idx = [];
    const limb = new T.Color(skin.limb), shoe = new T.Color(skin.shoe), c = new T.Color();
    for (let i = 0; i < 4 * tube; i++) limb.toArray(col, i * 3);
    for (let l = 0; l < 4; l++) for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) {
      const a = l * tube + i * RAD + j, b = l * tube + i * RAD + ((j + 1) % RAD);
      idx.push(a, b, a + RAD, b, b + RAD, a + RAD);
    }
    this.at = [];
    let v = 4 * tube;
    for (const [g, tint] of [[GLOVE, null], [GLOVE, null], [SHOE, shoe], [SHOE, shoe]]) {
      this.at.push(v);
      const n = g.attributes.position.count;
      for (let i = 0; i < n; i++) { c.fromBufferAttribute(g.attributes.color, i); if (tint && c.r > 0.9) c.copy(tint); c.toArray(col, (v + i) * 3); }
      for (let i = 0; i < g.index.count; i++) idx.push(v + g.index.getX(this.at.length === 1 ? i - (i % 3) + 2 - (i % 3) : i)); // the left glove is mirrored
      v += n;
    }
    this.g.setAttribute('position', new T.BufferAttribute(this.p, 3).setUsage(T.DynamicDrawUsage));
    this.g.setAttribute('normal', new T.BufferAttribute(this.n, 3).setUsage(T.DynamicDrawUsage));
    this.g.setAttribute('color', new T.BufferAttribute(col, 3));
    this.g.setIndex(idx);
    this.mesh = new T.Mesh(this.g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  /** Limb l from a over b to c (local), then its glove or shoe. */
  set(l, a, b, c, thick, flat) {
    const { p, n } = this, d = V[0], u = V[1], w = V[2], o = V[3];
    let k = l * (SEG + 1) * RAD * 3;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, q = 1 - t;
      o.set(0, 0, 0).addScaledVector(a, q * q).addScaledVector(b, 2 * q * t).addScaledVector(c, t * t);
      d.set(0, 0, 0).addScaledVector(a, -q).addScaledVector(b, q - t).addScaledVector(c, t).normalize();
      if (i === 0) { u.set(d.z, d.x, d.y); }
      u.addScaledVector(d, -u.dot(d)).normalize(); w.crossVectors(d, u);
      for (let j = 0; j < RAD; j++) {
        const an = (j / RAD) * 6.2832, x = Math.cos(an), y = Math.sin(an);
        const nx = u.x * x + w.x * y, ny = u.y * x + w.y * y, nz = u.z * x + w.z * y;
        p[k] = o.x + nx * thick; p[k + 1] = o.y + ny * thick; p[k + 2] = o.z + nz * thick;
        n[k++] = nx; n[k++] = ny; n[k++] = nz;
      }
    }
    // the end piece: y along the arm for gloves, upright for shoes
    const g = l < 2 ? GLOVE : SHOE, gp = g.attributes.position.array, gn = g.attributes.normal.array, cnt = g.attributes.position.count, s = this.k * (l === 0 ? -1 : 1);
    if (l >= 2) { if (flat > 0.5) { d.set(0, 1, 0); w.set(0, 0, 1); } else { w.set(d.x, d.y, d.z).multiplyScalar(-1); d.copy(w); w.set(0, 0, 1).addScaledVector(d, -d.z).normalize(); } } else { w.set(0, 0, 1).addScaledVector(d, -d.z); if (w.lengthSq() < 1e-4) w.set(0, 1, 0); w.normalize(); }
    u.crossVectors(d, w);
    let m = this.at[l] * 3;
    for (let i = 0; i < cnt; i++) {
      const x = gp[i * 3] * s, y = gp[i * 3 + 1] * this.k, z = gp[i * 3 + 2] * this.k, X = gn[i * 3] * Math.sign(s), Y = gn[i * 3 + 1], Z = gn[i * 3 + 2];
      p[m] = c.x + u.x * x + d.x * y + w.x * z; p[m + 1] = c.y + u.y * x + d.y * y + w.y * z; p[m + 2] = c.z + u.z * x + d.z * y + w.z * z;
      n[m++] = u.x * X + d.x * Y + w.x * Z; n[m++] = u.y * X + d.y * Y + w.y * Z; n[m++] = u.z * X + d.z * Y + w.z * Z;
    }
  }
  done() { this.g.attributes.position.needsUpdate = true; this.g.attributes.normal.needsUpdate = true; }
}
const V = Array.from({ length: 12 }, () => new T.Vector3());
const Q1 = new T.Quaternion(), Q2 = new T.Quaternion(), E1 = new T.Euler();

// --- hats, made for a head of radius 1 around the origin ------------------------
const HATS = {
  sailor: (k, m) => { k.cyl(m, 0.98, 0.9, 0.42, 0, 0.62, 0, { c: '#ffffff', n: 24 }); k.torus(m, 0.96, 0.13, 0, 0.45, 0, { r: [Math.PI / 2, 0, 0], c: '#17408b' }); k.ball(m, 0.9, 0, 0.82, 0, { s: [1, 0.35, 1], c: '#ffffff' }); k.box(m, 0.16, 0.5, 0.03, 0.12, 0.2, -1.0, { c: '#17408b', r: [0.2, 0, 0.2] }); k.box(m, 0.16, 0.5, 0.03, -0.12, 0.2, -1.0, { c: '#17408b', r: [0.2, 0, -0.2] }); },
  beanie: (k, m) => { k.ball(m, 1.06, 0, 0.36, 0, { s: [1, 0.92, 1], c: '#e8534a', n: 24 }); k.torus(m, 0.98, 0.19, 0, 0.34, 0, { r: [Math.PI / 2, 0, 0], c: '#ffffff' }); k.ball(m, 0.32, 0, 1.45, 0, { c: '#ffffff' }); for (let i = 0; i < 12; i++) k.ball(m, 0.15, Math.cos(i * 2.4) * 0.22, 1.45 + 0.24 * Math.sin(i * 1.7), Math.sin(i * 2.4) * 0.22, { c: '#f2f2f2', n: 8 }); },
  antenna: (k, m) => { for (const s of [-1, 1]) { k.tube(m, [[0.35 * s, 0.8, 0], [0.55 * s, 1.35, 0.05], [0.85 * s, 1.75, 0.2]], 0.055, { c: '#8d93a8' }); k.ball(m, 0.2, 0.85 * s, 1.8, 0.2, { c: '#ff8a2a' }); } k.torus(m, 0.93, 0.08, 0, 0.42, 0, { r: [Math.PI / 2, 0, 0], c: '#ff8a2a' }); },
  horns: (k, m) => { const s = paint({ metalness: 0.85, roughness: 0.35 }); k.ball(s, 1.07, 0, 0.38, 0, { s: [1, 0.86, 1], c: '#9aa3ad', n: 24 }); k.torus(s, 1.03, 0.1, 0, 0.36, 0, { r: [Math.PI / 2, 0, 0], c: '#c58f3a' }); k.box(s, 0.16, 0.9, 0.12, 0, 0.75, 0.86, { c: '#c58f3a', r: [-0.5, 0, 0] });
    for (const x of [-1, 1]) k.tube(m, [[0.85 * x, 0.65, 0], [1.4 * x, 0.8, 0], [1.75 * x, 1.25, 0.05], [1.7 * x, 1.75, 0.15]], (t) => 0.24 * (1 - t * 0.92), { c: '#f1e4c4' }); },
  nigiri: (k, m) => { const s = paint({ roughness: 0.22 }); k.ball(s, 1, 0, 0.92, 0.06, { s: [0.95, 0.34, 1.55], c: '#ff7f50', n: 24 }); for (let i = -2; i <= 2; i++) k.torus(s, 0.88 - Math.abs(i) * 0.13, 0.035, 0, 0.92, i * 0.36 + 0.06, { s: [1, 0.36, 1], c: '#ffd9c2', n: 20 }); k.torus(m, 0.99, 0.09, 0, 0.42, 0, { s: [1, 1, 3], c: '#12261c', r: [0, 0, 0] }); },
  witch: (k, m) => { k.cyl(m, 1.75, 1.85, 0.08, 0, 0.55, 0, { c: '#2a1f38', n: 28 }); k.tube(m, [[0, 0.5, 0], [0, 1.1, 0], [0.1, 1.8, -0.05], [0.45, 2.3, -0.1], [0.85, 2.35, -0.1]], (t) => 0.98 * (1 - t) ** 0.8 + 0.03, { c: '#2a1f38', k: 16 }); k.torus(m, 0.93, 0.11, 0, 0.7, 0, { r: [Math.PI / 2, 0, 0], c: '#7dff9a' }); },
  wig: (k, m) => { k.ball(m, 1.12, 0, 0.42, -0.12, { s: [1, 0.95, 1], c: '#f4f2ec', n: 24 }); for (let r = 0; r < 3; r++) for (const s of [-1, 1]) k.cyl(m, 0.26, 0.26, 0.55, 1.02 * s, 0.25 - r * 0.5, -0.1, { r: [Math.PI / 2, 0, 0], c: '#e9e6dc', n: 14 }); for (let i = 0; i < 7; i++) k.ball(m, 0.36, Math.sin(i * 0.9 - 2.7) * 0.75, 0.98 + 0.12 * (i % 2), Math.cos(i * 0.9 - 2.7) * -0.1 + 0.45, { c: '#f4f2ec', n: 12 }); k.box(m, 0.5, 0.2, 0.12, 0, -0.35, -1.12, { c: '#7a1530' }); },
  crown: (k) => { const g = paint({ metalness: 1, roughness: 0.18 }); k.cyl(g, 0.98, 0.92, 0.3, 0, 0.6, 0, { c: '#ffd23f', n: 28 }); for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; k.cone(g, 0.3, 0.62, Math.cos(a) * 0.86, 1.0, Math.sin(a) * 0.86, { c: '#ffd23f', n: 6 }); k.ball(g, 0.12, Math.cos(a) * 0.86, 1.36, Math.sin(a) * 0.86, { c: i % 2 ? '#e8364f' : '#3aa0ff', n: 10 }); } },
  nightcap: (k, m) => { k.tube(m, [[0, 0.35, 0], [0, 0.95, -0.05], [0.35, 1.5, -0.1], [0.95, 1.3, 0], [1.3, 0.6, 0.1]], (t) => 1.05 * (1 - t) ** 0.85 + 0.06, { c: '#5a7fd8', k: 16 }); k.ball(m, 0.27, 1.32, 0.5, 0.1, { c: '#ffffff' }); k.torus(m, 1.0, 0.2, 0, 0.42, 0, { r: [Math.PI / 2, 0, 0], c: '#ffffff' }); },
};
const hatCache = new Map();
function hat(name) {
  if (!hatCache.has(name)) { const k = new Kit(), g = new T.Group(); HATS[name](k, paint({ roughness: 0.75 })); hatCache.set(name, k.build(g)); }
  return hatCache.get(name).clone();
}

// smile, open, wide, wob, browUp, browAngry, blush, lid (0 open .. 1 shut), pupil, dizzy, skew, gazeX, gazeY
const FACES = {
  calm: [0.45, 0, 0.8, 0, 0, 0, 0.35, 0.18, 1, 0, 0],
  happy: [1, 0.35, 1, 0, 0.5, 0, 0.8, 0.1, 1.1, 0, 0],
  nervous: [-0.45, 0.02, 0.75, 1, 0.7, -0.9, 0.1, -0.15, 0.7, 0, 0],
  scared: [-0.6, 0.85, 0.72, 0.4, 1.1, -1, 0, -0.3, 0.42, 0, 0],
  scream: [-0.1, 1.25, 0.75, 0.3, 1.3, -0.8, 0, -0.35, 0.35, 0, 0],
  dizzy: [-0.3, 0.3, 0.6, 1, 0.3, -0.3, 0.3, 0, 1, 1, 0],
  faint: [-0.4, 0.2, 0.5, 0, 0.4, -0.8, 0, 1, 1, 0, 0],
  asleep: [0.2, 0.12, 0.35, 0, 0.1, 0, 0.6, 1, 1, 0, 0],
  smug: [0.9, 0.02, 0.8, 0, 0.55, 0.35, 0.7, 0.52, 1, 0, 1],
  laugh: [1.1, 0.95, 1.05, 0, 0.8, 0, 1, 0.6, 1, 0, 0],
  angry: [-0.8, 0.1, 0.9, 0.2, -0.5, 1.2, 0.2, 0.2, 0.8, 0, 0],
};

class Pin {
  constructor(set, d, i) {
    const { spec, skin, type } = set;
    this.i = i; this.d = d; this.set = set;
    this.k = spec.faceR / 0.0318;
    this.h = spec.profile.at(-1)[0];
    this.g = new T.Group();
    this.in = new T.Group(); // squash and sway
    this.g.add(this.in);
    const body = new T.Mesh(bodyGeo(type), set.mat(d.special));
    body.castShadow = body.receiveShadow = true;
    this.limbs = new Limbs(skin, this.k);
    this.fm = faceMaterial();
    const face = new T.Mesh(set.patch, this.fm);
    this.in.add(body, face, this.limbs.mesh);
    const r = spec.faceR, er = r * 0.5;
    this.em = eyeMaterial({ iris: skin.iris, white: '#ffffff', size: 0.78, pupil: 'round' });
    this.eyes = [-1, 1].map((s) => {
      const g = new T.Group();
      const x = s * r * 0.45, y = spec.face + r * 0.08, R = profileR(spec.profile, y);
      g.position.set(x, y, Math.sqrt(Math.max(1e-6, R * R - x * x)) - er * 0.42);
      const eye = new T.Mesh(set.eyeGeo, this.em);
      eye.scale.set(er, er * 1.12, er);
      const lid = new T.Mesh(set.lidGeo, set.lidMat);
      lid.scale.set(er * 1.08, er * 1.2, er * 1.08);
      g.add(eye, lid);
      this.in.add(g);
      return { g, eye, lid, s };
    });
    const hn = d.special === 'gold' ? 'crown' : d.special === 'friend' ? 'nightcap' : skin.hat;
    if (hn) {
      this.hat = hat(hn);
      this.hat.position.y = Math.max(spec.face + 0.004 * this.k, this.h - r * 1.25);
      this.hat.scale.setScalar(r * 1.03);
      this.hat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.in.add(this.hat);
    }
    if (d.special === 'friend') { const m = new T.Mesh(new T.TorusGeometry(0.052 * this.k, 0.017 * this.k, 10, 28), paint({ color: '#ff7a1a', vertexColors: false })); m.rotation.x = Math.PI / 2; m.position.y = this.h * 0.52; this.in.add(m); }
    this.f = [...FACES.calm];
    this.mood = 'calm';
    this.pose = 'rest';
    this.hands = [new T.Vector3(), new T.Vector3()]; this.hv = [new T.Vector3(), new T.Vector3()];
    this.feet = [new T.Vector3(), new T.Vector3()]; this.fv = [new T.Vector3(), new T.Vector3()];
    this.t = Math.random() * 20;
    this.lift = 0; this.reset = true; this.blink = Math.random() * 4; this.squash = 0; this.sv = 0;
    this.prev = new T.Vector3();
  }

  /** mood: a key of FACES, pose: rest, up, hips, point, hands, run, cover, flail */
  act(mood, pose, dur = 1e9) { this.mood = mood; this.pose = pose || this.pose; this.until = this.t + dur; }

  update(dt, look, mate) {
    this.t += dt;
    if (this.until && this.t > this.until) { this.until = 0; this.mood = this.d.special === 'friend' ? 'asleep' : 'calm'; this.pose = 'rest'; }
    const { spec } = this.set, k = this.k, f = this.f, to = FACES[this.mood], w = 1 - Math.exp(-dt * 14);
    for (let i = 0; i < to.length; i++) f[i] += (to[i] - f[i]) * w;
    const u = this.fm.userData.u, laugh = this.mood === 'laugh' ? Math.abs(Math.sin(this.t * 14)) : 1;
    u.smile.value = f[0]; u.open.value = Math.max(0, f[1] * laugh); u.wide.value = f[2]; u.wob.value = f[3]; u.brow.value.set(f[4], f[5]); u.blush.value = f[6]; u.skew.value = f[10];
    this.em.userData.u.uPupil.value = 0.5 * f[8]; this.em.userData.u.uDizzy.value = f[9];
    this.blink -= dt; if (this.blink < 0) this.blink = 1.5 + Math.random() * 5;
    const bl = this.blink < 0.14 ? Math.sin((this.blink / 0.14) * Math.PI) : 0;
    const g = this.g, up = V[4].set(0, 1, 0).applyQuaternion(g.quaternion).y;
    let gx = 0, gy = 0;
    if (look) { V[5].copy(look); g.updateMatrixWorld(); g.worldToLocal(V[5]); V[5].y -= spec.face; V[5].normalize(); gx = Math.max(-0.7, Math.min(0.7, V[5].x * 1.4)); gy = Math.max(-0.5, Math.min(0.5, V[5].y * 1.4)); }
    for (const e of this.eyes) { e.eye.rotation.set(-gy, gx, 0); e.lid.rotation.x = -0.95 + Math.max(f[7], bl) * 2.1; }
    // sway, tremble and running feet: only for show, the body itself is Rapier's
    const standing = up > 0.95, run = this.pose === 'run';
    this.lift += ((run ? 0.05 * k : 0) - this.lift) * Math.min(1, dt * 18);
    this.sv += (-this.squash * 260 - this.sv * 13) * dt; this.squash += this.sv * dt;
    const tremble = this.mood === 'nervous' || this.mood === 'scared' ? 0.02 : 0, party = this.mood === 'laugh' || this.mood === 'happy' ? 0.07 : 0;
    const sw = standing ? Math.sin(this.t * 1.7 + this.i) * 0.018 + Math.sin(this.t * 47 + this.i) * tremble + Math.sin(this.t * 13) * party : 0;
    this.in.rotation.z = sw + (run ? Math.sin(this.t * 30) * 0.09 : 0);
    this.in.position.y = this.lift + (standing && party ? Math.abs(Math.sin(this.t * 13)) * 0.012 * k : 0);
    this.in.scale.set(1 - this.squash * 0.5, 1 + this.squash, 1 - this.squash * 0.5);
    this.arms(dt, standing, run, mate);
  }

  hop(v = 1) { this.sv += v; }

  arms(dt, standing, run, mate) {
    const k = this.k, h = this.h, { spec } = this.set, g = this.g, len = 0.115 * k, t = this.t, ys = Math.min(h * 0.6, spec.neck * 0.92);
    const rs = profileR(spec.profile, ys) * 0.96;
    this.in.updateMatrixWorld(true);
    const inv = M1.copy(this.in.matrixWorld).invert();
    // did the pin jump somewhere (new rack, replay)? then so do its limbs
    if (this.prev.distanceToSquared(g.position) > 0.04) this.reset = true;
    this.prev.copy(g.position);
    for (let a = 0; a < 2; a++) {
      const s = a ? 1 : -1, S = V[6].set(s * rs, ys, 0), H = V[7];
      let stiff = 240, damp = 17;
      const p = standing || run ? this.pose : 'flail';
      if (p === 'up') H.set(s * (rs + 0.05 * k), ys + 0.1 * k + Math.sin(t * 19 + a * 2) * 0.012 * k, 0.03 * k);
      else if (p === 'hips') H.set(s * rs * 1.25, ys - 0.055 * k, 0.03 * k);
      else if (p === 'point') { if (a) H.set(rs * 0.7, ys + 0.012 * k + Math.sin(t * 12) * 0.006, len * 0.95); else H.set(-rs * 0.5, ys - 0.07 * k, rs + 0.02 * k); }
      else if (p === 'cover') H.set(s * spec.faceR * 0.55, spec.face + 0.006 * k, spec.faceR + 0.016 * k);
      else if (p === 'cross') H.set(-s * rs * 0.7, ys - 0.03 * k + a * 0.012 * k, rs + 0.03 * k);
      else if (p === 'run') H.set(s * rs * 1.4, ys - 0.02 * k, 0.06 * k * Math.sin(t * 30 + a * Math.PI));
      else if (p === 'wave') { if (a) H.set(rs + 0.045 * k + Math.sin(t * 11) * 0.02 * k, ys + 0.1 * k, 0.01); else H.set(-rs - 0.035 * k, ys - 0.085 * k, 0.01); }
      else if (p === 'flail') { H.set(s * (rs + 0.06 * k), ys - 0.02 * k, 0); stiff = 55; damp = 5; }
      else H.set(s * (rs + 0.034 * k + Math.sin(t * 2 + this.i) * 0.003), ys - 0.088 * k, 0.012 * k);
      this.in.localToWorld(H);
      if (mate && p !== 'flail' && Math.sign(mate.g.position.x - g.position.x) === s) { // hand in hand
        H.copy(g.position).lerp(mate.g.position, 0.5); H.y += ys * 0.82; stiff = 500; damp = 40;
      }
      this.spring(this.hands[a], this.hv[a], H, stiff, damp, dt);
      const L = V[8].copy(this.hands[a]).applyMatrix4(inv), d = V[9].subVectors(L, S), dl = d.length(), max = mate ? len * 1.7 : len;
      if (dl > max) { L.copy(S).addScaledVector(d, max / dl); this.hands[a].copy(L).applyMatrix4(this.in.matrixWorld); }
      const mid = V[10].addVectors(S, L).multiplyScalar(0.5), slack = Math.sqrt(Math.max(0, len * len - Math.min(dl, len) ** 2)) * 0.75;
      mid.x += s * slack * 0.8; mid.y -= slack * 0.55; mid.z -= slack * 0.15;
      this.limbs.set(a, S, mid, L, 0.0052 * k);
    }
    for (let a = 0; a < 2; a++) {
      const s = a ? 1 : -1, S = V[6].set(s * 0.011 * k, 0.006, 0.002), H = V[7], b = spec.profile[1][1];
      if (run) { const ph = t * 30 + a * Math.PI; H.set(s * 0.016 * k, -this.lift + Math.max(0, Math.sin(ph)) * 0.02 * k, Math.cos(ph) * 0.03 * k); }
      else if (standing) H.set(s * 0.0165 * k, 0, b * 0.62);
      else H.set(s * 0.02 * k, -0.05 * k, 0);
      this.in.localToWorld(H);
      const rigid = standing || run;
      if (rigid) { this.feet[a].copy(H); this.fv[a].set(0, 0, 0); } else this.spring(this.feet[a], this.fv[a], H, 60, 4, dt);
      const L = V[8].copy(this.feet[a]).applyMatrix4(inv), d = V[9].subVectors(L, S), dl = d.length(), max = 0.065 * k;
      if (dl > max) { L.copy(S).addScaledVector(d, max / dl); this.feet[a].copy(L).applyMatrix4(this.in.matrixWorld); }
      const mid = V[10].addVectors(S, L).multiplyScalar(0.5); mid.z += run ? 0.012 * k : 0;
      this.limbs.set(2 + a, S, mid, L, 0.0058 * k, rigid ? 1 : 0);
    }
    this.limbs.done();
    this.reset = false;
  }

  spring(p, v, to, k, c, dt) {
    if (this.reset) { p.copy(to); v.set(0, 0, 0); return; }
    for (let n = Math.min(6, Math.ceil(dt / 0.008)), h = dt / n; n > 0; n--) { v.addScaledVector(V[11].subVectors(to, p), k * h); v.y -= 3 * h; v.multiplyScalar(Math.max(0, 1 - c * h)); p.addScaledVector(v, h); }
  }

  dispose() { this.g.removeFromParent(); this.limbs.g.dispose(); this.limbs.mesh.material.dispose(); this.fm.dispose(); this.em.dispose(); }
}
const M1 = new T.Matrix4();

export class PinSet {
  constructor(parent) {
    this.parent = parent;
    this.list = [];
    this.eyeGeo = new T.SphereGeometry(1, 20, 14);
    this.lidGeo = new T.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  }

  mat(special) { return (this.mats[special || ''] ||= bodyMaterial(this.skin, this.spec, special)); }

  /** rack: the pins of the simulation: [{ special, trait, mate }] */
  build(type, skinName, rack) {
    this.clear();
    this.type = type; this.spec = PINS[type]; this.skin = SKINS[skinName];
    this.mats = {};
    this.patch = facePatch(this.spec);
    this.lidMat = new T.MeshStandardMaterial({ color: new T.Color(this.skin.base).multiplyScalar(0.86), roughness: 0.4, side: T.DoubleSide });
    this.list = rack.map((d, i) => { const p = new Pin(this, d, i); this.parent.add(p.g); if (d.special === 'friend') p.act('asleep', 'rest'); return p; });
  }

  clear() {
    for (const p of this.list) p.dispose();
    for (const m of Object.values(this.mats || {})) m.dispose();
    this.patch?.dispose(); this.lidMat?.dispose();
    this.list = [];
  }

  /** Reads transforms from a snapshot of the simulation. */
  place(snap, off = 7) {
    this.list.forEach((p, i) => { const k = off + i * 7; p.g.position.set(snap[k], snap[k + 1], snap[k + 2]); p.g.quaternion.set(snap[k + 3], snap[k + 4], snap[k + 5], snap[k + 6]); p.g.visible = snap[k + 1] > -4; });
  }

  update(dt, look) {
    for (const p of this.list) if (p.g.visible) p.update(dt, look, p.d.mate !== undefined && p.d.mate !== null && p.linked ? this.list[p.d.mate] : null);
  }
}
