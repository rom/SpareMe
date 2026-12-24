// Procedural surfaces for the venues: wood, stone, metal, ice ... computed
// in the shader from the position in the room, so nothing is ever blurry
// and nothing has to be downloaded.

import * as T from '../../vendor/three.js';
import { NOISE, bump, shared } from './materials.js';

const LIB = /* glsl */`${NOISE}
float fbm(vec3 p){ return vnoise(p) * .5 + vnoise(p * 2.03 + 7.) * .25 + vnoise(p * 4.1 + 3.) * .15 + vnoise(p * 8.3) * .1; }
float cell(vec2 p, out float id){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec3 r = h33(vec3(i + g, 1.)); float d = length(g + r.xy - f); if (d < a) { b = a; a = d; id = r.z; } else if (d < b) b = d; }
  return b - a; }
vec2 plane(vec3 p, vec3 n){ vec3 a = abs(n); return a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy; }
float edge(float x, float w){ float a = fwidth(x) + 1e-5; float f = abs(fract(x) - .5); return smoothstep(.5 - w - a, .5 - w + a, f) * clamp(w * 3. / a, 0., 1.); }
`;

// Every kind sets col (starts as c1), rgh and H (height for the bump).
const KINDS = {
  plain: 'col *= .92 + .16 * fbm(P * 3.);',
  wood: `{ float al = dir == 0 ? P.x : dir == 1 ? P.y : P.z;
      vec2 q = plane(P, N); float ac = dir == 0 ? (abs(N.y) > .5 ? P.z : P.y) : dir == 1 ? (abs(N.x) > .5 ? P.z : P.x) : (abs(N.y) > .5 ? P.x : P.y);
      float id = floor(ac / k.x); al += h31(vec3(id, 3., 1.)) * 7.; float sg = floor(al / k.y); float tone = h31(vec3(id, sg, 5.));
      float w = vnoise(vec3(ac * 9., al * 1.1, tone * 40.)) * 5.;
      float g = vnoise(vec3(ac * 70. + w * 3., al * 2.2, tone * 9.)) * .6 + vnoise(vec3(ac * 190., al * 7., tone * 3.)) * .4;
      float gap = max(edge(ac / k.x, .02), edge(al / k.y, .02 * k.x / k.y));
      col = mix(c1, c2, clamp(g * .75 + (tone - .5) * .8, 0., 1.)) * (1. - gap * .65); rgh += (g - .5) * .2 + gap * .3; H = g * .25 - gap * 1.4; }`,
  brick: `{ vec2 q = plane(P, N) / k; float r = floor(q.y); q.x += .5 * mod(r, 2.); float id = h31(vec3(floor(q.x), r, 2.)); float m = max(edge(q.x, .03), edge(q.y, .03 * k.x / k.y));
      float n = fbm(P * 9.); col = mix(c1, c2, id * .8 + n * .3) * (.75 + .5 * n); col = mix(col, vec3(.16, .15, .14), m * .8); H = n * .9 - m * 2.; rgh = mix(rgh, 1., m); }`,
  stone: `{ float id; vec2 q = plane(P, N) / k.x; q += .16 * vec2(vnoise(P * 3.), vnoise(P * 3. + 9.)); float d = cell(q, id); float m = 1. - smoothstep(.03, .11, d); float n = fbm(P * 7.);
      col = mix(c1, c2, id * .7 + n * .4) * (.65 + .6 * n) * (1. - .7 * m); H = n * 1.3 + smoothstep(0., .25, d) * 2.2; rgh -= .08 * n; }`,
  rock: `{ float n = fbm(P * k.x), n2 = fbm(P * k.x * 5.); col = mix(c1, c2, smoothstep(.25, .75, n)) * (.7 + .55 * n2); H = n * 5. + n2 * 2.; }`,
  dust: `{ float n = fbm(P * 1.7), n2 = fbm(P * 22.); vec2 q = P.xz * 1.1; float id; float c = 0.; vec2 i = floor(q);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 r = h33(vec3(i + vec2(x, y), 4.)); float s = .1 + .32 * r.z * r.z; float d = length(i + vec2(x, y) + r.xy - q) / s; c += smoothstep(1.35, 1., d) * (smoothstep(.55, 1., d) * 1.5 - .75) * step(.35, r.z); }
      col = mix(c1, c2, n) * (.8 + .4 * n2) * (1. + .22 * c); H = c * 5. + n * 4. + n2 * .7; }`,
  metal: `{ vec2 q = plane(P, N) / k; float m = max(edge(q.x, .008), edge(q.y, .008 * k.x / k.y)); vec2 f = abs(fract(q) - .5) * k; float rv = 1. - smoothstep(.006, .009, length(max(k * .5 - f, 0.) - .035));
      float n = vnoise(P * vec3(3., 160., 3.)) * .5 + vnoise(P * 5.) * .5; col = mix(c1, c2, h31(vec3(floor(q), 1.)) * .5 + .3 * n) * (1. - .55 * m); H = rv * 2.5 - m * 3. + n * .15; rgh += .16 * (n - .5) + m * .3; }`,
  ice: `{ float n = fbm(P * 1.6), id; float cr = cell(P.xz * .55 + n * .6 + P.y * .4, id); float l = 1. - smoothstep(.0, .035, cr); float f = vnoise(P * vec3(18., 5., 5.));
      col = mix(c1, c2, n) + l * .35 + .05 * f; rgh += .35 * smoothstep(.45, .8, n) ; H = n * .8 + f * .15 - l; }`,
  snow: `{ float n = fbm(P * 2.2), s = h31(floor(P * 260.)); col = mix(c1, c2, 1. - n) + step(.9965, s) * 1.6 * smoothstep(.02, .004, fwidth(P.x) + fwidth(P.z)); H = n * 3. + vnoise(P * 60.) * .5; }`,
  tile: `{ vec2 q = plane(P, N) / k; float m = max(edge(q.x, .015), edge(q.y, .015)); float id = mod(floor(q.x) + floor(q.y), 2.); float v = fbm(P * 3. + id * 9.); float vein = 1. - smoothstep(.0, .05, abs(fbm(P * 2.3 + id * 5.) - .5));
      col = mix(c1, c2, id) * (.86 + .25 * v); col = mix(col, vec3(.5), vein * .16); col *= 1. - m * .5; H = -m; rgh += m * .4; }`,
  cloth: `{ vec2 q = plane(P, N); float w = sin(q.x * 900.) * sin(q.y * 900.); float n = fbm(P * 4.); col = mix(c1, c2, smoothstep(.35, .7, n) * .6) * (.95 + .08 * w * smoothstep(.004, .001, fwidth(q.x))); H = n * 1.5; }`,
  damask: `{ vec2 q = plane(P, N) / k; vec2 f = fract(q) - .5; vec2 i = floor(q); if (mod(i.x, 2.) > .5) f.y = fract(q.y + .5) - .5; f.x = abs(f.x); float a = atan(f.y, f.x), r = length(f * vec2(1., .8));
      float s = r - .2 - .1 * cos(a * 3.) - .05 * cos(a * 7.); float m = smoothstep(.012, -.012, s) * (1. - smoothstep(.0, .015, abs(s + .07) - .008) * .0) - smoothstep(.02, .0, abs(s + .06)) * .8; float n = fbm(P * 2.);
      col = mix(c1, c2, clamp(m, 0., 1.)) * (.75 + .45 * n); rgh -= .25 * clamp(m, 0., 1.); H = m * .5; }`,
  water: `{ vec3 q = P * k.x; float t = uTime * .5; float n = vnoise(q + vec3(t, 0., t * .6)) + .5 * vnoise(q * 2.3 - vec3(t, 0., t)); col = mix(c1, c2, smoothstep(.55, 1.15, n)); col += smoothstep(1.12, 1.25, n) * .5; H = n * 6.; }`,
};
const DIRS = { x: 0, y: 1, z: 2 };

const made = new Map();
/**
 * kind: a key of KINDS. o: { c1, c2, k: [size, size], dir: 'x'|'y'|'z',
 * rough, metal, bump, emissive, glow, side }. The same options give the
 * same material.
 */
export function surface(kind, o = {}) {
  const id = kind + JSON.stringify(o);
  if (made.has(id)) return made.get(id);
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0, side: o.side ? T.DoubleSide : T.FrontSide });
  const u = { c1: { value: new T.Color(o.c1 || '#ffffff') }, c2: { value: new T.Color(o.c2 || o.c1 || '#ffffff') }, k: { value: new T.Vector2(...(o.k || [1, 1])) }, dir: { value: DIRS[o.dir || 'z'] }, uGlow: { value: new T.Color(o.glow || 0).multiplyScalar(o.glowK ?? 1) } };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uTime: shared.time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vNn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vNn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP, vNn; uniform vec3 c1, c2, uGlow; uniform vec2 k; uniform int dir; uniform float uTime; ${LIB}\nfloat H, rgh;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec3 P = vP, N = normalize(vNn), col = c1; rgh = roughness; H = 0.; ${KINDS[kind]} diffuseColor.rgb *= col; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(rgh, .04, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${bump('H', (o.bump ?? 0.003).toFixed(5))}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlow;');
  };
  m.customProgramCacheKey = () => `s-${kind}-${o.bump ?? 0.003}`;
  made.set(id, m);
  return m;
}

/** Glowing material (neon, lamps); k above 1 feeds the bloom. */
export function glow(color, k = 3) {
  const id = `g${color}${k}`;
  if (!made.has(id)) made.set(id, new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k) }));
  return made.get(id);
}
/** Smooth painted, metal or glass-like material; colour by vertex. */
export function paint(o = {}) {
  const id = 'p' + JSON.stringify(o);
  if (!made.has(id)) made.set(id, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, ...o }));
  return made.get(id);
}
export function glass(color = '#cfe8ff', opacity = 0.18, o = {}) {
  const id = `gl${color}${opacity}${JSON.stringify(o)}`;
  if (!made.has(id)) made.set(id, new T.MeshStandardMaterial({ color, roughness: 0.05, metalness: 0.1, transparent: true, opacity, depthWrite: false, ...o }));
  return made.get(id);
}

/** A shader material that ends like the built-in ones (tone, colour space). */
export class ShaderMat extends T.ShaderMaterial {
  constructor(o) { const i = o.fragmentShader.lastIndexOf('}'); super({ ...o, fragmentShader: `${o.fragmentShader.slice(0, i)}\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }); }
}
