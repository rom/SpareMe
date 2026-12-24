// What the venues share: approach, stands, the wall above the pins, ball
// return, skies, flames, lamps.

import * as T from '../../vendor/three.js';
import { LANE } from '../core/specs.js';
import { NOISE, shared } from './materials.js';
import { canvasTex } from './kit.js';
import { paint, surface, glow, ShaderMat } from './surfaces.js';

const EDGE = LANE.half + LANE.gutter + 0.09; // where the lane unit ends
export { EDGE };
export const rnd = (seed) => { let a = seed; return (lo = 0, hi = 1) => { a = (a * 16807 + 11) % 2147483647; return lo + ((a % 100000) / 100000) * (hi - lo); }; };

/** The floor: in front of the foul line and on both sides of the lane. */
export function floors(k, front, side, { w = 6, y = -0.02, back = 9 } = {}) {
  k.box(front, w * 2, 0.4, back, 0, -0.2, back / 2, { b: 0, flat: true });
  for (const s of [-1, 1]) k.box(side, w - EDGE, 0.4, 21.6, s * (EDGE + (w - EDGE) / 2), y - 0.2, -10.8, { flat: true });
}

/** The pit: side walls beside the pins, the curtain and the front above. */
export function pit(k, v, { side, front, tex, w = 1.72, h = 1.35, y = 0.74, glowK = 0, emissive = 1, curtain = '#14151c' }) {
  for (const s of [-1, 1]) k.box(side, 0.1, 1.5, 3.1, s * (EDGE + 0.05), 0.45, -19.1, { b: 0.01 });
  k.box(paint({ roughness: 0.95 }), 2.2, 2.6, 0.1, 0, 0.7, -20.62, { c: curtain, flat: true });
  k.box(paint({ roughness: 0.95 }), 2.2, 0.1, 2.0, 0, -0.45, -19.9, { c: '#0a0a0e', flat: true });
  k.box(side, 2 * EDGE + 0.2, 0.1, 3.1, 0, y + h + 0.05, -19.1, { b: 0.01 });
  if (front) k.box(front, w, h, 0.12, 0, y + h / 2, -17.52, { b: 0.02 });
  if (tex) {
    const m = new T.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: emissive, roughness: 0.5 });
    const q = new T.Mesh(new T.PlaneGeometry(w - 0.08, h - 0.08), m); q.position.set(0, y + h / 2, -17.455); v.add(q);
    v.sign = m;
  }
  // a lamp hidden behind the front lights the pins
  k.box(glow('#fff6dd', 2.5), 1.3, 0.02, 0.05, 0, y - 0.005, -17.62, { flat: true });
}

/** Steps for spectators on side s; registers a place per person. */
export function stands(k, v, mat, s, { x = 3.2, z0 = -3, z1 = -14, rows = 3, rise = 0.32, depth = 0.8, gap = 0.72, base = 0 } = {}) {
  for (let r = 0; r < rows; r++) {
    const X = s * (x + r * depth + depth / 2), h = rise * (r + 1);
    k.box(mat, depth, h, z0 - z1, X, base + h / 2, (z0 + z1) / 2, { b: 0.015 });
    for (let z = z0 - 0.45 - (r % 2) * 0.3; z > z1 + 0.3; z -= gap) v.crowd.push([X, base + h, z, -s * (Math.PI / 2 - 0.25 - 0.3 * ((z - z1) / (z0 - z1)))]);
  }
}
export function audience(v, list) { for (const [x, y, z, ry = Math.PI] of list) v.crowd.push([x, y, z, ry]); }

/** The machine that brings the balls back, with a few balls on it. */
export function ballReturn(k, v, { c1 = '#2b303c', c2 = '#d8162f', x = 1.32, z = 2.1, balls = ['#ff4f9a', '#2f8fd8', '#ffd23f', '#38b04a'] } = {}) {
  const m = paint({ roughness: 0.3, metalness: 0.2 }), chrome = paint({ metalness: 1, roughness: 0.18 }), b = paint({ roughness: 0.08 });
  k.slab(m, [[-0.75, 0], [0.75, 0], [0.75, 0.5], [0.5, 0.66], [-0.45, 0.62], [-0.75, 0.42]], 0.46, x - 0.23, 0, z, { r: [0, Math.PI / 2, 0], c: c1, bevel: 0.03 });
  k.box(m, 0.52, 0.05, 1.35, x, 0.17, z, { c: c2 });
  for (const s of [-1, 1]) k.tube(chrome, [[x + s * 0.17, 0.62, z + 0.72], [x + s * 0.17, 0.7, z + 0.2], [x + s * 0.17, 0.7, z - 0.35], [x + s * 0.17, 0.6, z - 0.75]], 0.016, { c: '#e8ecf5' });
  balls.forEach((c, i) => { k.ball(b, 0.1085, x + (i % 2 ? 0.02 : -0.02), 0.79, z + 0.52 - i * 0.235, { c, n: 28 }); });
}

/** A sky dome painted by a piece of shader: vec3 d (direction) -> vec3 c. */
export function sky(v, frag, uniforms = {}) {
  const m = new ShaderMat({ side: T.BackSide, depthWrite: false, uniforms: { uTime: shared.time, ...uniforms },
    vertexShader: 'varying vec3 vD; void main(){ vD = (modelMatrix * vec4(position, 0.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vD; uniform float uTime; ${NOISE} float fbm(vec3 p){ return vnoise(p) * .5 + vnoise(p * 2.03 + 7.) * .25 + vnoise(p * 4.1 + 3.) * .15 + vnoise(p * 8.3) * .1; }
      float stars(vec3 d, float n){ vec3 q = d * n; vec3 r = h33(floor(q)); float s = length(fract(q) - .5 - (r - .5) * .6); return smoothstep(.09, .0, s) * step(.86, r.z) * (.4 + 3. * r.x * r.x); }
      ${uniforms.pars || ''} void main(){ vec3 d = normalize(vD), c = vec3(0.); ${frag} gl_FragColor = vec4(c, 1.);       }` });
  delete m.uniforms.pars;
  const q = new T.Mesh(new T.SphereGeometry(80, 48, 32), m); q.renderOrder = -5; q.frustumCulled = false;
  v.add(q);
  return q;
}

const flameMat = new Map();
/** A living flame; h in metres. */
export function flame(v, x, y, z, h = 0.5, c1 = '#ffd36a', c2 = '#ff4a12', lean = null) {
  const key = c1 + c2;
  if (!flameMat.has(key)) flameMat.set(key, new ShaderMat({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime: shared.time, c1: { value: new T.Color(c1) }, c2: { value: new T.Color(c2) }, uWind: shared.wind },
    vertexShader: `attribute float seed; uniform vec3 uWind; varying vec2 vUv; varying float vS; void main(){ vUv = uv; vec4 o = modelMatrix * vec4(0., 0., 0., 1.); vS = o.x * 3.1 + o.z * 1.7; vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
      vec4 p = viewMatrix * o; vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; vec3 rt = normalize(cross(up, vec3(0., 0., 1.))); p.xyz += rt * position.x * s.x + up * position.y * s.y; p.xyz += (viewMatrix * vec4(uWind * uv.y * uv.y * s.y * 2.6, 0.)).xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec2 vUv; varying float vS; uniform float uTime; uniform vec3 c1, c2; ${NOISE} void main(){ vec2 p = vec2((vUv.x - .5) * 2., vUv.y); float n = vnoise(vec3(p.x * 2.2, p.y * 2.6 - uTime * 3.2, vS)) * .7 + vnoise(vec3(p.x * 5., p.y * 5. - uTime * 5.5, vS + 4.)) * .35;
      p.x += (n - .5) * .55 * p.y; float w = .62 * pow(max(0., 1. - p.y), .7) * smoothstep(-.05, .16, p.y); float f = smoothstep(0., .5, w - abs(p.x)) * smoothstep(1., .35, p.y + (n - .5) * .9); vec3 c = mix(c2, c1, smoothstep(.1, .55, f)); c = mix(c, vec3(1., .95, .8), smoothstep(.6, 1., f)); gl_FragColor = vec4(c * f * 2.6, f); }` }));
  const q = new T.Mesh(flameGeo, flameMat.get(key)); q.position.set(x, y, z); q.scale.set(h * 0.62, h, 1); q.frustumCulled = false; q.renderOrder = 4;
  v.add(q);
  return q;
}
const flameGeo = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0);

/** A soft halo that always faces the camera. */
const haloTex = () => (haloTex.t ||= canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }));
export function halo(v, x, y, z, s, c, o = 0.5) {
  const q = new T.Sprite(new T.SpriteMaterial({ map: haloTex(), color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false }));
  q.position.set(x, y, z); q.scale.setScalar(s); v.add(q); return q;
}

/** A visible cone of light. */
export function beam(v, x, y, z, tx, ty, tz, r, color, k = 0.16) {
  const a = new T.Vector3(x, y, z), b = new T.Vector3(tx, ty, tz), len = a.distanceTo(b);
  const g = new T.CylinderGeometry(0.05, r, len, 28, 1, true).translate(0, -len / 2, 0).rotateX(-Math.PI / 2);
  const m = new ShaderMat({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color(color).multiplyScalar(k) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec2 vUv; varying vec3 vN, vV; uniform vec3 c; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6) * smoothstep(.0, .85, vUv.y); gl_FragColor = vec4(c * f, 1.); }' });
  const q = new T.Mesh(g, m); q.position.copy(a); q.lookAt(b); q.renderOrder = 6; v.add(q); return q;
}

/** Falling or floating specks: snow, dust, petals, embers. */
export function specks(v, n, { box = [12, 6, 26], at = [0, 3, -8], vel = [0, -0.4, 0], size = 0.03, color = '#ffffff', sway = 0.3, k = 1, add = false } = {}) {
  const p = new Float32Array(n * 3), r = rnd(n + 7);
  for (let i = 0; i < n; i++) { p[i * 3] = r(); p[i * 3 + 1] = r(); p[i * 3 + 2] = r(); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
  const m = new ShaderMat({ transparent: true, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending, uniforms: { uTime: shared.time, B: { value: new T.Vector3(...box) }, A: { value: new T.Vector3(...at) }, vel: { value: new T.Vector3(...vel) }, c: { value: new T.Color(color).multiplyScalar(k) }, size: { value: size }, sway: { value: sway }, uH: v.uH, uWind: shared.wind },
    vertexShader: 'uniform float uTime, size, sway, uH; uniform vec3 A, B, vel, uWind; varying float vA; void main(){ float s = fract(position.x * 91.7); vec3 q = fract(position + (vel + uWind * 1.5) * uTime * (.7 + .6 * s) / B) - .5; vA = smoothstep(.5, .4, abs(q.y)) * (.5 + .5 * s); vec3 w = A + q * B + sway * vec3(sin(uTime * (.6 + s) + s * 40.), 0., cos(uTime * (.5 + s) + s * 60.)); vec4 p = modelViewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * p; gl_PointSize = max(1., size * (.5 + s) * uH / -p.z); }',
    fragmentShader: 'uniform vec3 c; varying float vA; void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard; gl_FragColor = vec4(c, vA * smoothstep(.5, .15, d)); }' });
  const q = new T.Points(g, m); q.frustumCulled = false; q.renderOrder = 5; v.add(q); return q;
}

/** A hanging cloth (banner, sail) that moves in the wind. */
export function banner(v, tex, w, h, x, y, z, { ry = 0, amp = 0.05, pin = 'top', color = 0xffffff, emissive = 0, r } = {}) {
  const m = new T.MeshStandardMaterial({ map: tex || null, color, side: T.DoubleSide, roughness: 0.9, transparent: !!tex, alphaTest: 0.4 });
  if (emissive) { m.emissive = new T.Color(0xffffff); m.emissiveMap = tex; m.emissiveIntensity = emissive; }
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.time; s.uniforms.uWind = shared.wind;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n{ float k = ${pin === 'left' ? 'uv.x' : '1. - uv.y'}; float a = ${amp.toFixed(3)} * k; float ph = position.x * 3. + position.y * 2.; transformed.z += a * (sin(uTime * 2.1 + ph) + .5 * sin(uTime * 3.7 + ph * 1.9)) + uWind.x * k * .5; }`);
  };
  m.customProgramCacheKey = () => `banner${amp}${pin}`;
  const q = new T.Mesh(new T.PlaneGeometry(w, h, 14, 14), m); q.position.set(x, y, z); q.rotation.set(...(r || [0, ry, 0])); q.castShadow = q.receiveShadow = true; v.add(q); return q;
}

/** Text on a canvas, sized to fit. */
export function fitText(g, s, x, y, max, size, font = '"Lilita One", system-ui, sans-serif') {
  do g.font = `${size}px ${font}`; while (g.measureText(s).width > max && (size -= 2) > 8);
  g.fillText(s, x, y);
  return size;
}
/** Letters with outline and glow for signs. */
export function neonText(g, s, x, y, max, size, color, core = '#fff') {
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.shadowColor = color; g.shadowBlur = size * 0.5;
  const f = fitText(g, s, x, y, max, size); fitText(g, s, x, y, max, size);
  g.shadowBlur = size * 0.15; g.fillStyle = core; fitText(g, s, x, y, max, f); g.shadowBlur = 0;
}
export { surface, paint, glow, canvasTex, ShaderMat };
