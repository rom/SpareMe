// The lane itself: boards or ice or belts, the oil on them, gutters, the
// pinsetter, zones and the aiming guide. The floor mirrors the scene.

import * as T from '../../vendor/three.js';
import { LANE } from '../core/specs.js';
import { NOISE, shared } from './materials.js';
import { Kit, canvasTex } from './kit.js';
import { paint, surface, glow, ShaderMat } from './surfaces.js';

const H = LANE.half, G = LANE.gutter, END = LANE.tail;

/** Renders the scene as seen in a mirror at y = 0. */
export class Mirror {
  constructor(size = 0.5) {
    this.size = size;
    this.rt = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, samples: 0 });
    this.cam = new T.PerspectiveCamera();
    this.matrix = new T.Matrix4();
    this.on = true;
  }
  render(r, scene, camera, w, h) {
    const W = Math.max(16, Math.round(w * this.size)), HH = Math.max(16, Math.round(h * this.size));
    if (this.rt.width !== W || this.rt.height !== HH) this.rt.setSize(W, HH);
    const c = this.cam, p = new T.Vector3().setFromMatrixPosition(camera.matrixWorld), f = new T.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
    c.position.set(p.x, -p.y, p.z);
    c.up.set(0, 1, 0).transformDirection(camera.matrixWorld); c.up.y *= -1;
    c.lookAt(p.x + f.x, -(p.y + f.y), p.z + f.z);
    c.near = camera.near; c.far = camera.far;
    c.projectionMatrix.copy(camera.projectionMatrix);
    c.updateMatrixWorld();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // everything below the floor must not show up in the mirror
    const pl = new T.Plane(new T.Vector3(0, 1, 0), -0.002).applyMatrix4(c.matrixWorldInverse), P = c.projectionMatrix.elements;
    const q = new T.Vector4((Math.sign(pl.normal.x) + P[8]) / P[0], (Math.sign(pl.normal.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    const k = new T.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); k.multiplyScalar(2 / k.dot(q));
    P[2] = k.x; P[6] = k.y; P[10] = k.z + 1; P[14] = k.w;
    const old = r.getRenderTarget(), sh = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, c);
    r.setRenderTarget(old); r.shadowMap.autoUpdate = sh;
  }
}

/** Makes a floor material reflect. gloss 0..1, blur in mip levels */
export function mirrored(mat, mirror, { gloss = 0.6, blur = 1.5 } = {}) {
  const old = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  const u = { tMirror: { value: mirror.rt.texture }, mMirror: { value: mirror.matrix }, uGloss: { value: new T.Vector3(gloss, blur, 1) } };
  mat.userData.mirror = u;
  mat.onBeforeCompile = (s, r) => {
    old.call(mat, s, r);
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 mMirror; varying vec4 vM; varying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 w = modelMatrix * vec4(transformed, 1.); vW = w.xyz; vM = mMirror * w; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMirror; uniform vec3 uGloss; varying vec4 vM; varying vec3 vW; float oil = 0.;')
      .replace('#include <opaque_fragment>', `if (uGloss.z > .5 && vW.y < .01) { vec2 uv = vM.xy / vM.w; vec3 vn = (vec4(normal, 0.) * viewMatrix).xyz; uv += vn.xz * .06; float ndv = saturate(dot(normalize(vViewPosition), normal)); float f = .05 + .95 * pow(1. - ndv, 4.);
        float lod = uGloss.y * (1.2 - oil * .9); vec3 rf = vec3(0.); vec2 px = exp2(lod) / vec2(textureSize(tMirror, 0));
        rf += textureLod(tMirror, uv, lod).rgb * .4 + textureLod(tMirror, uv + px * vec2(0., 1.3), lod).rgb * .2 + textureLod(tMirror, uv - px * vec2(0., 1.3), lod).rgb * .2 + textureLod(tMirror, uv + px * vec2(1.3, 0.), lod).rgb * .1 + textureLod(tMirror, uv - px * vec2(1.3, 0.), lod).rgb * .1;
        rf = clamp(rf, vec3(0.), vec3(5.)); if (!(rf.x + rf.y + rf.z >= 0.)) rf = vec3(0.);
        outgoingLight = mix(outgoingLight, rf, saturate(f * uGloss.x * (1. + oil * .5))); }\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => key + '+mirror';
  return mat;
}

const LSTYLE = { wood: 0, ice: 1, metal: 2, old: 3, belt: 4, dark: 5, marble: 6 };
/** The surface of the lane; reads the oil from a small texture. */
function laneMaterial(o) {
  const m = new T.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.12, envMapIntensity: 0.7 });
  const u = (m.userData.u = { uStyle: { value: LSTYLE[o.style] }, c1: { value: new T.Color(o.c1) }, c2: { value: new T.Color(o.c2) }, c3: { value: new T.Color(o.mark || '#6b1f1a') }, tOil: { value: null }, uOil: { value: 0 }, ins: { value: new T.Vector4(0, 0, 0, 0) }, uGlow: { value: new T.Color(o.glow || 0) } });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uTime: shared.time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; uniform vec3 c1, c2, c3, uGlow; uniform int uStyle; uniform float uTime, uOil; uniform sampler2D tOil; uniform vec4 ins; vec3 em = vec3(0.); float rg = .3; ${NOISE}
      float ed(float x, float w){ float a = fwidth(x) + 1e-5; float f = abs(fract(x) - .5); return smoothstep(.5 - w - a, .5 - w + a, f) * clamp(w * 3. / a, 0., 1.); }
      float tri(vec2 p, vec2 s){ p.x = abs(p.x); return max(p.x / s.x + p.y / s.y - 1., -p.y / s.y) ; }`)
      .replace('#include <color_fragment>', `{ vec3 P = vP; float d = -P.z; vec3 col;
        if (ins.x > 0. && P.x < ${(-H).toFixed(4)} + ins.x && P.z < ins.z && P.z > ins.w) discard;
        if (ins.y > 0. && P.x > ${H.toFixed(4)} - ins.y && P.z < ins.z && P.z > ins.w) discard;
        float ac = (P.x + ${H.toFixed(4)}) / ${(2 * H).toFixed(4)} * 39.; float id = floor(ac), al = P.z + h31(vec3(id, 1., 2.)) * 3.;
        if (uStyle == 0 || uStyle == 3 || uStyle == 5) { float sg = floor(al / 1.4), tone = h31(vec3(id, sg, 3.));
          float g = vnoise(vec3(P.x * 320. + vnoise(vec3(P.x * 30., al * 2., tone * 9.)) * 5., al * 5., tone * 30.)) * .65 + vnoise(vec3(P.x * 90., al * 1.7, tone * 11.)) * .35;
          col = mix(c1, c2, clamp((tone - .5) * .75 + g * .7, 0., 1.)); float gap = ed(ac, uStyle == 0 ? .012 : .03); col *= 1. - gap * (uStyle == 0 ? .28 : .55);
          if (d > 4.6 && d < 17.2 && uStyle == 0) col *= vec3(.93, .9, .86);
          if (uStyle != 0) { float w = vnoise(P * vec3(9., 1., 2.3)); col *= .68 + .5 * w; rg = .42 - w * .16; } else rg = .25 + g * .06; }
        else if (uStyle == 1) { float n = vnoise(P * 2.3) * .6 + vnoise(P * 7.) * .4; float cr = abs(vnoise(P * vec3(2.6, 1., 1.3) + 4.) - .5); col = mix(c1, c2, n) + .3 * smoothstep(.018, .0, cr); float sk = smoothstep(.985, 1., vnoise(vec3(P.x * 60. + sin(P.z * 1.3) * 9., P.z * .4, 2.))); col += sk * .4; rg = .08 + .3 * n * n; }
        else if (uStyle == 2) { vec2 q = vec2(P.x / .1318, P.z / .5); float g = max(ed(q.x, .012), ed(q.y + .5 * mod(floor(q.x), 2.), .004)); col = mix(c1, c2, h31(vec3(floor(q.x), floor(q.y + .5 * mod(floor(q.x), 2.)), 1.)) * .7); col *= 1. - g * .55; em += uGlow * (ed(P.x / ${H.toFixed(4)} * .5 + .5, .018) * 1.6 + g * .1); rg = .3 + .1 * vnoise(P * 30.); }
        else if (uStyle == 4) { float i = floor(d / 18.3 * 4.); float dir = mod(i, 2.) < .5 ? 1. : -1.; bool on = d > 0. && d < 18.3; float x = P.x - (on ? dir * uTime * .42 : 0.); vec2 q = vec2(x / .16, d / .24); col = mix(c1, c2, h31(vec3(floor(q.x), i, 3.)) * .5 + .2 * vnoise(P * 30.)); float g = ed(q.x, .03); col *= 1. - g * .6;
          float a = ed((x + abs(fract(d / 1.14) - .5) * dir * -.6) / .48, .1); if (on) col = mix(col, c3, a * .5); float jn = smoothstep(.03, .02, abs(fract(d / 4.575 + .5) - .5) * 4.575); col = mix(col, vec3(.6, .62, .66), jn); rg = .42; }
        else { vec2 q = vec2(P.x / .1757, P.z / .1757); float ck = mod(floor(q.x + 3.) + floor(q.y), 2.); float v = vnoise(P * 9. + ck * 5.) * .6 + vnoise(P * 23.) * .4; col = mix(c1, c2, ck) * (.82 + .3 * v); col = mix(col, vec3(.95, .78, .4), smoothstep(.035, .0, abs(v - .5)) * .35); float m = max(ed(q.x, .012), ed(q.y, .012)); col = mix(col, vec3(.8, .58, .2), m * .8); rg = .12; }
        // range markers: arrows, dots, foul line
        float mk = 0., w = fwidth(P.x) + fwidth(P.z) * .3;
        for (int i = -3; i <= 3; i++) { float x = float(i) * .1318; vec2 p = vec2(P.x - x, d - (4.75 - abs(float(i)) * .32 + .0)); mk = max(mk, smoothstep(w / .02, -w / .02, tri(p, vec2(.021, .16)))); }
        for (int i = -4; i <= 4; i++) if (i != 0) { vec2 p = vec2(P.x - float(i) * .0791 - sign(float(i)) * .0659, d - 2.1); mk = max(mk, smoothstep(w, -w, length(p) - .0085)); }
        if (uStyle != 4 || d < 17.) col = mix(col, uStyle == 2 ? uGlow * .6 : c3, mk * .92); if (uStyle == 2) em += uGlow * mk * 2.;
        col = mix(col, uStyle == 1 ? vec3(.8, .1, .12) : vec3(.04), smoothstep(.02, .012, abs(d - .0)));
        oil = texture2D(tOil, vec2(P.x / ${(2 * H).toFixed(4)} + .5, d / 18.29)).r * step(0., d) * step(d, 18.29);
        float film = oil * uOil; vec3 rb = .5 + .5 * cos(6.28 * (vnoise(vec3(P.x * 6., P.z * 1.2, uTime * .1)) * 1.6 + vec3(0., .33, .67)));
        col = mix(col, mix(vec3(.05, .35, .95), rb, .3), film * .5); em += film * vec3(.0, .05, .16); rg = mix(rg, .06, oil * .75);
        diffuseColor.rgb = col; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rg;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += em;');
  };
  m.customProgramCacheKey = () => 'lane';
  return m;
}

/** The lane with everything that belongs to it. style: see venues.js */
export class Lane3D {
  constructor(parent, style, mirror) {
    this.g = new T.Group();
    parent.add(this.g);
    this.mat = laneMaterial(style.lane);
    if (mirror) mirrored(this.mat, mirror, { gloss: style.lane.gloss ?? 0.75, blur: style.lane.blur ?? 1.6 });
    this.oil = new T.DataTexture(new Uint8Array(64 * 256), 64, 256, T.RedFormat);
    this.oil.minFilter = this.oil.magFilter = T.LinearFilter; this.oil.needsUpdate = true;
    this.mat.userData.u.tOil.value = this.oil;
    const geo = new T.PlaneGeometry(H * 2, 19.2, 1, 24).rotateX(-Math.PI / 2).translate(0, 0, -9.6);
    this.lane = new T.Mesh(geo, this.mat);
    this.lane.receiveShadow = true;
    this.g.add(this.lane);
    const k = new Kit(), gut = surface(style.gutter?.kind || 'metal', { c1: '#3a3f4a', c2: '#23262e', k: [1, 2.4], rough: 0.35, metal: 0.5, ...(style.gutter || {}) }), cap = paint(style.cap === 'gold' ? { metalness: 1, roughness: 0.22 } : { roughness: 0.35 });
    for (const s of [-1, 1]) {
      const pipe = new T.CylinderGeometry(G / 2, G / 2, 19.2, 18, 1, true, -Math.PI / 2, Math.PI); pipe.rotateX(Math.PI / 2);
      const idx = pipe.index.array; for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; // seen from inside
      const n = pipe.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
      k.add(gut, pipe, s * (H + G / 2), -0.004, -9.6);
      k.box(cap, 0.09, 0.05, 19.2, s * (H + G + 0.045), 0.004, -9.6, { c: style.capColor || '#30343e', b: 0.012 });
      if (style.capGlow) k.box(glow(style.capGlow, 2.2), 0.012, 0.012, 17.3, s * (H + G + 0.045), 0.031, -8.65, { flat: true });
    }
    k.build(this.g);
    this.extra = new T.Group(); this.g.add(this.extra);
    this.anim = [];
    // the pinsetter: a sweep bar and a rack that comes down
    this.sweep = new T.Group();
    const m = new Kit(), steel = paint({ metalness: 0.8, roughness: 0.3 });
    m.box(steel, 2 * (H + G) - 0.03, 0.17, 0.035, 0, 0.1, 0, { c: style.bar || '#d8162f' });
    m.box(glow('#ffffff', 1.4), 1.0, 0.014, 0.006, 0, 0.13, 0.02, { flat: true });
    for (const s of [-1, 1]) m.box(steel, 0.05, 1.3, 0.06, s * (H + G - 0.05), 0.72, -0.02, { c: '#8a8f9a' });
    m.build(this.sweep); this.sweep.position.set(0, 1.5, -17.75); this.g.add(this.sweep);
    this.setter = new T.Group();
    m.box(steel, 1.3, 0.09, 1.05, 0, 0.5, -0.39, { c: '#59606e' });
    for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) m.cyl(steel, 0.06, 0.075, 0.08, (i - r / 2) * 0.3048, 0.43, -r * 0.264, { c: '#c4c9d4', n: 14 });
    m.build(this.setter); this.setter.position.set(0, 1.6, LANE.headPin); this.g.add(this.setter);
    this.guide = this.makeGuide();
  }

  setOil(surf, slick) {
    const a = this.oil.image.data;
    for (let j = 0; j < 256; j++) for (let i = 0; i < 64; i++) a[j * 64 + i] = Math.max(0, Math.min(1, surf.oil.amount((i / 63) * 2 - 1, j / 255))) * 255;
    if (slick) a.fill(255);
    this.oil.needsUpdate = true;
  }
  showOil(v) { this.mat.userData.u.uOil.value = v; }

  /** Zones, moved gutters and bumpers of the current set-up. */
  setup(setup, bumpers) {
    this.extra.clear(); this.anim = [];
    const ins = setup.insets, k = new Kit(), u = this.mat.userData.u.ins.value;
    u.set(ins?.left || 0, ins?.right || 0, ins?.z0 || 0, ins?.z1 || 0);
    if (ins) {
      const s = ins.left ? -1 : 1, w = ins.left || ins.right, len = ins.z0 - ins.z1, m = paint({ roughness: 0.45, side: T.DoubleSide });
      const pipe = new T.CylinderGeometry(w / 2, w / 2, len, 16, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
      k.add(m, pipe, s * (H - w / 2), -0.004, (ins.z0 + ins.z1) / 2, { c: '#22252c' });
      for (const z of [ins.z0, ins.z1]) { k.box(m, w, 0.2, 0.02, s * (H - w / 2), -0.11, z, { c: '#3a3f4a' }); k.box(m, w + 0.04, 0.012, 0.05, s * (H - w / 2), 0.004, z, { c: '#ffd23f' }); }
      k.box(m, 0.02, 0.012, len, s * (H - w), 0.004, (ins.z0 + ins.z1) / 2, { c: '#ffd23f' });
    }
    if (bumpers) for (const s of [-1, 1]) {
      const m = paint({ roughness: 0.25 });
      for (let i = 0; i < 24; i++) k.cyl(m, 0.035, 0.035, 0.72, s * (H + 0.03), 0.09, -0.66 - i * 0.72, { r: [Math.PI / 2, 0, 0], c: i % 2 ? '#ffffff' : '#ff4f7b', n: 12 });
    }
    k.build(this.extra);
    for (const z of setup.zones) this.extra.add(this.zone(z));
  }

  zone(z) {
    const g = new T.Group(); g.position.set(z.x, 0, z.z);
    const decal = (w, d, frag, o = {}) => {
      const m = new ShaderMat({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: o.add ? T.AdditiveBlending : T.NormalBlending, uniforms: { uTime: shared.time, asp: { value: d / w } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec2 vUv; uniform float uTime, asp; ${NOISE} void main(){ vec2 p = (vUv - .5) * 2.; vec4 c = vec4(0.); ${frag} if (c.a < .01) discard; gl_FragColor = c; }` });
      const q = new T.Mesh(new T.PlaneGeometry(w, d), m); q.rotation.x = -Math.PI / 2; q.position.y = 0.0025; g.add(q);
    };
    const puddle = (c1, c2) => `float a = atan(p.y, p.x); float r = length(p) + .16 * vnoise(vec3(p * 2.6, 3.)) + .06 * sin(a * 5.); float m = smoothstep(.96, .9, r); float e = smoothstep(.9, .78, r); float h = smoothstep(.5, .75, vnoise(vec3(p * 3. + 5., uTime * .2))); c = vec4(mix(${c1} * .6, ${c2}, e * .6 + h * .5) + smoothstep(.13, .0, length(p - vec2(-.3, .35)) ) * .8, m * .92);`;
    if (z.kind === 'cola') { decal(z.w * 1.1, z.d * 1.1, puddle('vec3(.12, .04, .02)', 'vec3(.26, .1, .05)')); const k = new Kit(), m = paint({ roughness: 0.3 }); k.cyl(m, 0.034, 0.028, 0.11, 0.34, 0.035, 0.2, { r: [0, 0.5, Math.PI / 2], c: '#e8364f' }); k.cyl(m, 0.004, 0.004, 0.16, 0.24, 0.045, 0.15, { r: [0, 0.5, Math.PI / 2 - 0.2], c: '#ffffff' }); k.build(g); }
    if (z.kind === 'wasabi') decal(z.w * 1.08, z.d * 1.05, puddle('vec3(.25, .5, .1)', 'vec3(.5, .8, .25)'));
    if (z.kind === 'boost') decal(z.w, z.d, 'float v = fract(vUv.y * 3. - uTime * 1.8 + abs(p.x) * -.45); float s = smoothstep(.0, .12, v) * smoothstep(.62, .4, v) * smoothstep(1., .8, abs(p.x)); float fr = smoothstep(.9, .95, max(abs(p.x), abs(p.y) + .0)); c = vec4(vec3(1.6, .75, .15) * (s * 1.6 + fr), max(s, fr) * .9);', { add: true });
    if (z.kind === 'banana') {
      const k = new Kit(), m = paint({ roughness: 0.45, side: T.DoubleSide });
      for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.4, c = Math.cos(a), s = Math.sin(a); k.tube(m, [[0, 0.07, 0], [c * 0.045, 0.055, s * 0.045], [c * 0.09, 0.014, s * 0.09], [c * 0.15, 0.006, s * 0.15]], (t) => 0.02 * Math.sin(Math.min(1, t * 1.05 + 0.18) * Math.PI) + 0.004, { c: '#ffd92e', k: 7 }); }
      k.cyl(m, 0.008, 0.012, 0.035, 0, 0.085, 0, { c: '#7a5a1a' });
      k.build(g);
    }
    g.traverse((o) => { if (o.isMesh && !o.material.isShaderMaterial) o.castShadow = true; });
    return g;
  }

  // --- the aiming guide: dashes along the predicted path ---
  makeGuide() {
    const N = 120, pos = new Float32Array(N * 6), uv = new Float32Array(N * 4), idx = [];
    for (let i = 0; i < N; i++) { uv[i * 4] = -1; uv[i * 4 + 2] = 1; if (i) { const a = i * 2 - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new ShaderMat({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, side: T.DoubleSide, uniforms: { uTime: shared.time, col: { value: new T.Color('#ffe45e') }, len: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 vUv; uniform float uTime, len; uniform vec3 col; void main(){ float v = fract(vUv.y * 1.6 - uTime * 1.6 + abs(vUv.x) * .35); float d = smoothstep(.05, .15, v) * smoothstep(.75, .65, v); float a = (d * .85 + .15) * smoothstep(1., .75, abs(vUv.x)) * smoothstep(len, len * .7, vUv.y) * smoothstep(.0, .3, vUv.y); gl_FragColor = vec4(col * 1.7, a); }' });
    const q = new T.Mesh(g, m); q.frustumCulled = false; q.visible = false; q.renderOrder = 3; this.g.add(q);
    q.userData.N = N;
    return q;
  }
  /** path from predict(), shown for share (0..1) of its length. */
  aim(path, share, color) {
    const q = this.guide;
    q.visible = !!path && share > 0;
    if (!q.visible) return;
    const N = q.userData.N, p = q.geometry.attributes.position.array, uv = q.geometry.attributes.uv.array;
    const n = path.length - 1;
    let d = 0;
    for (let i = 0; i < N; i++) {
      const f = (i / (N - 1)) * n * 0.999, a = Math.floor(f), t = f - a, [x0, z0] = path[a], [x1, z1] = path[a + 1];
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, w = 0.032 + -z * 0.0017;
      p[i * 6] = x + (dz / l) * w; p[i * 6 + 1] = 0.004; p[i * 6 + 2] = z - (dx / l) * w; p[i * 6 + 3] = x - (dz / l) * w; p[i * 6 + 4] = 0.004; p[i * 6 + 5] = z + (dx / l) * w;
      if (i) d += (l * n) / N; uv[i * 4 + 1] = uv[i * 4 + 3] = d;
    }
    q.material.uniforms.len.value = Math.max(0.5, 18.3 * share);
    if (color) q.material.uniforms.col.value.set(color);
    q.geometry.attributes.position.needsUpdate = true; q.geometry.attributes.uv.needsUpdate = true;
  }

  dispose() { this.g.removeFromParent(); this.oil.dispose(); this.mat.dispose(); }
}
export { canvasTex };
