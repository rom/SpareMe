// Materials of the characters: shell fur, cloth with procedural prints,
// eyes. All are three.js standard materials with additions, so they react to
// the lights and the environment of every venue.

import * as T from '../../vendor/three.js';

/** Settings shared by all character materials. */
export const shared = { rim: { value: new T.Color(0x334466) }, time: { value: 0 }, wind: { value: new T.Vector3() } };

export const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

function patch(mat, { key, vert = '', vertPars = '', fragPars = '', color = '', rough = '', normal = '', uniforms = {}, rim = 1 }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uRim: shared.rim, uTime: shared.time, uWind: shared.wind });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float aux; varying vec3 vRest; varying float vAux; varying vec3 vRestN; uniform float uTime; uniform vec3 uWind; ${vertPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vRest = position; vAux = aux; vRestN = normal; ${vert}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest; varying float vAux; varying vec3 vRestN; uniform vec3 uRim; uniform float uTime; ${NOISE} ${fragPars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <opaque_fragment>', `{ float fr = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 3.);
         outgoingLight += uRim * fr * ${rim.toFixed(2)} * (.35 + diffuseColor.rgb); }\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => key;
  mat.shadowSide = T.FrontSide; // thin cloth would shadow itself
  return mat;
}

// a bump from a height function of the rest position
export const bump = (h, k) => `{ vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float b0 = ${h}; float bx = dFdx(b0), by = dFdy(b0);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det) * ${k} * (bx * r1 + by * r2) / max(abs(det), 1e-9); float px = max(length(dpx), length(dpy)), gl = length(g);
  g *= min(1., .9 / max(gl, 1e-6)) * min(1., .012 / max(px, 1e-6)); normal = normalize(normal - g); }`;

/** The skin under the fur; also bare skin where aux is 0. */
export function skinMaterial(o = {}) {
  return patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }), {
    key: 'skin' + (o.wet ? 'w' : ''), rim: 1.1,
    color: 'float bare = 1. - smoothstep(.02, .14, vAux); diffuseColor.rgb *= mix(.72, .93 + .14 * vnoise(vRest * 55.), bare);',
    rough: `roughnessFactor = mix(.95, ${o.wet ? '.28' : '.58'}, bare);`,
    normal: bump(`(vnoise(vRest * 90.) * .6 + vnoise(vRest * 210.) * .4) * bare`, o.wet ? '.0012' : '.0022'),
  });
}

/** Shell fur, drawn instanced: every instance is one layer. */
export function furMaterial(shells, len) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const uniforms = { uLen: { value: len }, uShells: { value: shells } };
  m.userData.u = uniforms;
  return patch(m, {
    key: 'fur', uniforms, rim: 1.5,
    vertPars: 'uniform float uLen, uShells; varying float vShell;',
    vert: `vShell = (float(gl_InstanceID) + 1.) / uShells;
      { float L = uLen * max(0., aux - .03); vec3 n = normalize(normal);
        vec3 comb = vec3(0., -1., 0.) - n * dot(vec3(0., -1., 0.), n);
        comb += .5 * vec3(sin(position.y * 31. + position.x * 23.), 0., cos(position.x * 29. + position.z * 17.)) * .5;
        vec3 sway = uWind + vec3(sin(uTime * 1.7 + position.y * 6.), 0., cos(uTime * 1.3 + position.x * 7.)) * .06;
        transformed += n * L * vShell * .86 + (comb * .75 + sway) * L * vShell * vShell; }`,
    fragPars: 'varying float vShell;',
    // one strand per cell; it gets thinner and is cut at its own height
    color: `if (vAux < .05) discard;
      { vec3 q = vRest * 330.; vec3 c = floor(q); vec3 r = h33(c); vec3 f = fract(q) - .5 - (r - .5) * .5;
        float d = length(f) * 1.55; float h = .35 + .65 * h31(c + 7.);
        float clump = vnoise(vRest * 42.); h *= .62 + .5 * clump;
        if (vShell > h * (1.06 - d * d * .55) || d > 1.08 - vShell * .5) discard;
        diffuseColor.rgb *= mix(.62, 1.3, pow(vShell, .8)) * (.86 + .28 * r.x) * (.88 + .24 * clump); }`,
  });
}

const STYLES = { shirt: 0, trim: 1, legs: 2, cape: 3 };
const PATTERNS = { solid: 0, stripe: 1, panel: 2, plaid: 3, dots: 4, sailor: 5, tux: 6, space: 7, chef: 8, stars: 9, royal: 10 };

/** The name and emblem on the back of a shirt. */
export function printTexture(text, sub, ink) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (s, size, max, font) => { do g.font = `${size}px ${font}`; while (g.measureText(s).width > max && (size -= 2) > 10); };
  if (text === 'crown') {
    g.beginPath(); g.moveTo(166, 200); g.lineTo(146, 90); g.lineTo(204, 140); g.lineTo(256, 60); g.lineTo(308, 140); g.lineTo(366, 90); g.lineTo(346, 200); g.closePath(); g.fill();
  } else {
    fit(text, 116, 470, '"Lilita One", system-ui, sans-serif');
    g.save(); g.translate(256, 104);
    // gently arched letters
    const w = g.measureText(text).width; let x = -w / 2;
    g.textAlign = 'left';
    for (const ch of text) { const cw = g.measureText(ch).width; const u = (x + cw / 2) / 256; g.save(); g.translate(x, u * u * 34); g.rotate(u * 0.24); g.fillText(ch, 0, 0); g.restore(); x += cw; }
    g.restore();
    g.textAlign = 'center';
    fit(sub || '', 40, 400, '"Lilita One", system-ui, sans-serif');
    g.fillText(sub || '', 256, 196);
    g.lineWidth = 7; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(256 + s * 60, 236); g.lineTo(256 + s * 150, 226); g.stroke(); }
    g.beginPath(); g.arc(256, 234, 13, 0, 7); g.fill();
  }
  const t = new T.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export function clothMaterial(opt, shirt) {
  const lin = (c) => new T.Color(c || '#ffffff');
  const p = { ...(shirt || {}), ...opt };
  const legs = opt.style === 'legs' || opt.style === 'cape';
  const uniforms = {
    c1: { value: lin(legs ? opt.color : p.c1) }, c2: { value: lin(legs ? opt.c2 || opt.color : p.c2) }, c3: { value: lin(p.c3) },
    uStyle: { value: STYLES[opt.style] }, uPat: { value: PATTERNS[shirt?.pattern] ?? 0 },
    dims: { value: new T.Vector4(shirt?.hem ?? 0.4, shirt?.neckY ?? 0.9, shirt?.chestY ?? 0.75, shirt?.w ?? 0.2) },
    print: { value: opt.back || (opt.style === 'shirt' && shirt?.back) ? printTexture(opt.back || shirt.back, opt.style === 'cape' ? '' : shirt.sub, '#fff') : null },
  };
  const m = new T.MeshPhysicalMaterial({ roughness: 0.82, metalness: 0, sheen: opt.style === 'cape' ? 1 : 0.45, sheenRoughness: 0.45, sheenColor: new T.Color(legs ? opt.color : p.c1).lerp(new T.Color('#fff'), 0.4), side: opt.style === 'cape' ? T.DoubleSide : T.FrontSide });
  return patch(m, {
    key: 'cloth', uniforms,
    fragPars: `uniform vec3 c1, c2, c3; uniform int uStyle, uPat; uniform vec4 dims; uniform sampler2D print;
      float ln(float d, float w){ float a = fwidth(d) + 1e-5; return 1. - smoothstep(w - a, w + a, abs(d)); }
      float st(float d){ float a = fwidth(d) + 1e-5; return smoothstep(-a, a, d); }
      float gStitch;`,
    color: `{ vec3 p = vRest; float trim = (vAux - .5) / 8.; vec3 col = c1; gStitch = 0.; float ax = abs(p.x);
      bool back = vRestN.z < -.15;
      if (uStyle == 0) {
        if (uPat == 1) col = mix(c1, c2, st(sin(p.y * 105.) - .35));
        else if (uPat == 2) { col = mix(c1, c2, st(p.z > 0. || !back ? (.055 - abs(ax - dims.w * .56)) * step(.0, p.z) - .02 : -1.)); }
        else if (uPat == 3) { float a = st(sin(p.x * 62. + p.z * 62.) - .25), b = st(sin(p.y * 62.) - .25); col = mix(c1, c3, a * .55); col = mix(col, c3, b * .55); col = mix(col, c2, max(ln(sin(p.x * 31. + p.z * 31.), .09), ln(sin(p.y * 31.), .09)) * .85); }
        else if (uPat == 4) { vec2 g = vec2(atan(p.x, p.z) * 6., p.y * 26.); g.x += .5 * step(1., mod(g.y, 2.)); col = mix(c1, c2, st(.24 - length(fract(g) - .5))); }
        else if (uPat == 5) { col = mix(c1, c2, st(sin(p.y * 120.) - .3)); }
        else if (uPat == 6) { float bib = st((p.y - dims.x - .05) * .62 + .02 - ax) * step(0., p.z) * st(ax * 0. + .115 - ax); col = mix(c1, c2, bib); col = mix(col, c3, ln(ax - .118, .0) );
          float bt = 1e3; for (int i = 0; i < 4; i++) bt = min(bt, length(vec2(p.x, p.y - dims.z - .075 + float(i) * .062))); if (p.z > 0.) col = mix(col, vec3(.01), st(.0085 - bt)); }
        else if (uPat == 7) { col = mix(c1, c2, max(ln(p.y - dims.x - .06, .013), ln(ax - dims.w - .035, .011))); gStitch = ln(fract(p.y * 9.) - .5, .03); }
        else if (uPat == 8) { col = c1; float d = p.x * .8 + (dims.y - p.y) * .55 - .03; if (p.z > 0.) { col = mix(col, c2, ln(d - .02, .014)); gStitch = ln(d, .004); } col = mix(col, c3, ln(p.y - dims.x - .085, .032)); }
        else if (uPat == 9) { vec3 q = p * 15.; vec3 i = floor(q); vec3 f = fract(q) - .5 - (h33(i) - .5) * .5; float a = atan(f.y, f.x + f.z), r = length(f); float s = r * (1. + .35 * cos(a * 5.)); col = mix(c1, c2, st(.17 * step(.45, h31(i)) - s)); }
        else if (uPat == 10) { vec2 g = vec2(p.x + p.z * .3, p.y) * 14.; vec2 f = abs(fract(vec2(g.x + g.y, g.x - g.y)) - .5); col = mix(c1, c1 * 1.5 + .01, st(.12 - min(f.x, f.y) * 1.)); col = mix(col, c2, st(.09 - length(fract(vec2(g.x + g.y, g.x - g.y)) - .5))); }
        if (uPat != 6 && uPat != 7) {
          col = mix(c3, col, st(trim));
          if (uPat != 8 && p.z > 0. && ax < .03 && p.y > dims.x + .03) { float by = fract((p.y - dims.x) * 11.5) - .5; col = mix(col, c2, st(.0078 - length(vec2(p.x, by / 11.5)))); }
        }
        gStitch = max(gStitch, ln(trim - .006, .0013) * step(0., sin((p.y + p.x + p.z) * 700.)));
        if (back) { vec2 uv = vec2(.5 - p.x / (dims.w * 1.62), .5 + (p.y - dims.z + .01) / (dims.w * .81)); if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) { float a = texture2D(print, uv).a; vec3 ink = (uPat == 1 || uPat == 5 || uPat == 7 || uPat == 8) ? c3 : c2; if (uPat == 1 || uPat == 5 || uPat == 4 || uPat == 9 || uPat == 3) col = mix(col, uPat == 5 ? c1 : (uPat == 1 ? c1 : c3), st(.46 - length((uv - .5) * vec2(1., 1.15)))); if (uPat == 1) ink = c2; col = mix(col, ink, a); } }
      } else if (uStyle == 1) { col = uPat == 6 ? c2 : (uPat == 5 ? c2 : c3); }
      else if (uStyle == 3) { col = mix(c2, c1, st(trim)); if (trim < 0.) col = mix(col, vec3(.02), st(.18 - length(fract(p.xy * 26.) - .5)) ); if (back) { vec2 uv = vec2(.5 - p.x / .3, .5 + (p.y - dims.z - .05) / .15); if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) col = mix(col, vec3(1., .57, .05), texture2D(print, uv).a); } }
      else { col = mix(mix(c1 * .72, c2, distance(c1, c2) > .01 ? 1. : 0.), c1, st(trim)); gStitch = ln(trim - .004, .0014) * step(0., sin((p.x + p.z) * 700.)); }
      float weave = sin(p.x * 900. + p.z * 900.) * sin(p.y * 900.);
      col *= .95 + .05 * weave * smoothstep(.004, .0008, fwidth(p.y)) + .1 * (vnoise(p * 9.) - .5);
      diffuseColor.rgb = mix(col, c2, gStitch * .6); }`,
    normal: bump('vnoise(vRest * vec3(16., 9., 16.)) * 1.4 + gStitch * .25', '.0035'),
  });
}

export function plainMaterial(kind, opt = {}) {
  const o = { vertexColors: true, roughness: 0.6, metalness: 0 };
  if (kind === 'metal') Object.assign(o, { metalness: 1, roughness: 0.24 });
  if (kind === 'hard') Object.assign(o, { roughness: 0.55 - 0.4 * (opt.gloss ?? 0.5) });
  if (kind === 'horn') o.roughness = 0.5;
  if (kind === 'leather') o.roughness = 0.34;
  if (kind === 'wet') o.roughness = 0.18;
  if (kind === 'plain') o.roughness = 0.8;
  const h = kind === 'horn' ? bump('vnoise(vRest * vec3(60., 60., 60.)) + .5 * vnoise(vRest * 140.)', '.004') : kind === 'leather' ? bump('vnoise(vRest * 260.)', '.0006') : '';
  return patch(new T.MeshStandardMaterial(o), { key: 'plain' + kind, normal: h, rim: kind === 'metal' ? 0.4 : 0.8 });
}

/** The eyeball: painted by direction, +z is the pupil. */
export function eyeMaterial(e) {
  const m = new T.MeshPhysicalMaterial({ roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 });
  const uniforms = { iris: { value: new T.Color(e.iris) }, white: { value: new T.Color(e.white) }, uSize: { value: e.size }, uPupil: { value: 0.42 }, uShape: { value: { round: 0, slit: 1, bar: 2 }[e.pupil] || 0 }, uDizzy: { value: 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uTime: shared.time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vD;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvD = normalize(position);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vD; uniform vec3 iris, white; uniform float uSize, uPupil, uDizzy, uTime; uniform int uShape; ${NOISE}`)
      .replace('#include <color_fragment>', `{ vec3 d = normalize(vD); vec2 p = d.xy / max(.05, 1. + d.z) * 2.; float r = length(p) / uSize, a = atan(p.y, p.x);
        vec3 col = white * (1. - .28 * smoothstep(.7, 2.4, length(p)));
        col = mix(col, vec3(.75, .2, .18), .12 * smoothstep(1.2, 2.6, length(p)));
        float fib = .72 + .4 * vnoise(vec3(a * 9., r * 2.5, 1.)) + .25 * vnoise(vec3(a * 26., r * 4., 5.));
        vec3 ir = iris * fib * mix(1.55, .6, smoothstep(.35, 1., r)); ir = mix(ir, iris * 2.1 + .05, smoothstep(.62, .42, r) * .4);
        ir += iris * .9 * smoothstep(.2, -.9, d.y * 2.) * smoothstep(1., .5, r);
        float w = fwidth(r) * 1.2; col = mix(col, ir, 1. - smoothstep(1. - w, 1. + w, r)); col = mix(col, vec3(.015), smoothstep(.12, 0., abs(r - .97)) * .85);
        float pr = r / uPupil; if (uShape == 1) pr = length(p * vec2(2.7, .9)) / uSize / uPupil; if (uShape == 2) pr = max(abs(p.x) * .72, abs(p.y) * 1.9) / uSize / uPupil;
        w = fwidth(pr); col = mix(col, vec3(.006), 1. - smoothstep(1. - w, 1. + w, pr));
        if (uDizzy > .01) { float sp = sin(a + length(p) * 14. - uTime * 9.); col = mix(col, mix(white, vec3(.03), smoothstep(-.2, .2, sp)), uDizzy); }
        diffuseColor.rgb = col; }`)
      .replace('#include <opaque_fragment>', `{ vec3 d = normalize(vD); float s1 = smoothstep(.2, .12, length(d.xy - vec2(-.24, .3))), s2 = smoothstep(.1, .05, length(d.xy - vec2(.2, -.2)));
        outgoingLight += (s1 * .95 + s2 * .35) * step(0., d.z) * (1. - uDizzy); }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'eye';
  m.userData.u = uniforms;
  return m;
}
