// The first four venues: Bosse's Bowl-O-Rama, the ship, the ice rink and
// the moon base. The others are in venues2.js.
//
// A venue is { lane, env, sun, lights, fog, grade, build(k, v) }. build()
// fills the kit k with static shapes; v collects the rest: v.add(object),
// v.anim(fn(t, dt, state)), v.crowd (places for spectators).

import * as T from '../../vendor/three.js';
import { shared } from './materials.js';
import { EDGE, rnd, floors, pit, stands, audience, ballReturn, sky, flame, halo, beam, specks, banner, neonText, surface, paint, glow, canvasTex, ShaderMat } from './venue-kit.js';
import { VENUES2 } from './venues2.js';

const PI = Math.PI;

// --- Bosse's Bowl-O-Rama: neon, nachos and a mirror ball -----------------------
const classic = {
  lane: { style: 'wood', c1: '#d79a56', c2: '#f0c98a', mark: '#7a2416', gloss: 0.85, blur: 1.4 }, capColor: '#1b1d2a', capGlow: '#ff2f8e', bar: '#ff4f7b',
  env: { sky: 0x3a2a66, ground: 0x2a1a1a, panels: [[0, 7, -4, 2, 14, 0xffe0c0, 3], [-8, 4, -4, 1, 10, 0xff2f8e, 4], [8, 4, -4, 1, 10, 0x25c8ff, 4]] }, envK: 0.75,
  sun: { c: '#ffe6cc', k: 1.6, p: [1.5, 9, 4] }, rim: '#ff5fae', fog: ['#150d2a', 0.018], bloom: 0.32,
  lights: [['#ff2f8e', 34, -3.2, 3.9, -6, 13], ['#25c8ff', 34, 3.2, 3.9, -6, 13], ['#ffb070', 26, 0, 3.2, 2.6, 9]],
  build(k, v) {
    const carpet = new T.MeshStandardMaterial({ roughness: 0.95, map: canvasTex(1024, 1024, (g) => {
      g.fillStyle = '#160f38'; g.fillRect(0, 0, 1024, 1024); const r = rnd(5), C = ['#ff2f8e', '#25c8ff', '#ffd23f', '#7dff6a', '#9a5cff'];
      for (let i = 0; i < 90; i++) { const x = r(0, 1024), y = r(0, 1024), c = C[i % 5]; g.strokeStyle = g.fillStyle = c; g.lineWidth = 9; g.save(); g.translate(x, y); g.rotate(r(0, 6.3)); g.beginPath();
        if (i % 4 === 0) { for (let q = 0; q < 60; q++) g.lineTo(q * 2 - 60, Math.sin(q * 0.35) * 14); g.stroke(); } else if (i % 4 === 1) { g.arc(0, 0, r(10, 26), 0, 7); g.stroke(); g.beginPath(); g.ellipse(0, 0, 44, 9, 0.4, 0, 7); g.lineWidth = 4; g.stroke(); } else if (i % 4 === 2) { g.moveTo(-20, 16); g.lineTo(0, -20); g.lineTo(20, 16); g.closePath(); g.fill(); } else { for (let q = 0; q < 10; q++) { const a = q * 0.628, R = q % 2 ? 10 : 25; g.lineTo(Math.cos(a) * R, Math.sin(a) * R); } g.closePath(); g.fill(); }
        g.restore(); }
    }, { repeat: [3, 2] }) });
    const wood = surface('wood', { c1: '#b87b41', c2: '#e2b172', k: [0.09, 1.6], rough: 0.32 }), dark = surface('plain', { c1: '#1a1530', rough: 0.8 }), chrome = paint({ metalness: 1, roughness: 0.2 }), pl = paint({ roughness: 0.35 });
    k.box(wood, 9.8, 0.4, 4.7, 0, -0.2, 2.35, { flat: true }); // approach
    const fl = new T.Mesh(new T.PlaneGeometry(14, 7), carpet); fl.rotation.x = -PI / 2; fl.position.set(0, 0.002, 8.2); fl.receiveShadow = true; v.add(fl);
    // four sleeping neighbours
    const board = surface('wood', { c1: '#c88c4b', c2: '#e8bd7e', k: [0.027, 1.4], rough: 0.28 }), gut = paint({ roughness: 0.5 });
    for (const n of [-2, -1, 1, 2]) {
      const X = n * 1.76;
      k.box(board, 1.054, 0.1, 19.2, X, -0.05, -9.6, { flat: true });
      for (const s of [-1, 1]) k.box(gut, 0.235, 0.1, 19.2, X + s * 0.6445, -0.12, -9.6, { c: '#262a36', flat: true });
      for (const s of [-1, 1]) if (n * s > 0 || true) k.box(gut, 0.05, 0.06, 19.2, X + s * 0.79, 0.0, -9.6, { c: '#1b1d2a', b: 0.01 });
      for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) k.lathe(paint({ roughness: 0.3 }), [[0.026, 0], [0.036, 0.057], [0.0605, 0.114], [0.058, 0.149], [0.031, 0.219], [0.0229, 0.254], [0.0266, 0.298], [0.0323, 0.343], [0.02, 0.375], [0, 0.381]], X + (i - r / 2) * 0.3048, 0, -18.29 - r * 0.264, { n: 14 });
      k.box(dark, 1.7, 2.3, 0.1, X, 0.6, -20.6, { flat: true });
      k.box(glow('#fff6dd', 2.2), 1.3, 0.02, 0.05, X, 0.735, -17.62, { flat: true });
    }
    for (const x of [-0.88, 0.88, -2.64, 2.64, -4.4, 4.4]) k.box(pl, 0.1, 1.5, 3.1, x, 0.4, -19.1, { c: '#241c44' });
    // the mural over all lanes
    const mural = canvasTex(2048, 420, (g, w, h) => {
      const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#24106a'); s.addColorStop(0.55, '#c22a8f'); s.addColorStop(0.8, '#ff9a4d'); s.addColorStop(1, '#ffd98a'); g.fillStyle = s; g.fillRect(0, 0, w, h);
      const r = rnd(9); g.fillStyle = '#fff'; for (let i = 0; i < 180; i++) g.fillRect(r(0, w), r(0, h * 0.4), 2, 2);
      for (const [cx, R] of [[w / 2, 150]]) { const q = g.createLinearGradient(0, h - 260, 0, h - 40); q.addColorStop(0, '#fff3a0'); q.addColorStop(1, '#ff3f7e'); g.fillStyle = q; g.beginPath(); g.arc(cx, h - 110, R, 0, 7); g.fill(); g.fillStyle = '#c93a86'; for (let i = 0; i < 6; i++) g.fillRect(cx - 170, h - 130 + i * 22, 340, 3 + i * 1.8); }
      for (const [c, base, amp, sd] of [['#5a1f86', 120, 90, 3], ['#2b1158', 60, 60, 8]]) { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); const z = rnd(sd); for (let x = 0; x <= w; x += 64) g.lineTo(x, h - base - z(0, amp)); g.lineTo(w, h); g.fill(); }
      g.strokeStyle = '#25e0ff'; g.lineWidth = 2; g.globalAlpha = 0.7; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, h - i * i * 2.4); g.lineTo(w, h - i * i * 2.4); g.stroke(); } for (let i = -30; i <= 30; i++) { g.beginPath(); g.moveTo(w / 2 + i * 34, h - 60); g.lineTo(w / 2 + i * 120, h); g.stroke(); } g.globalAlpha = 1;
      neonText(g, 'BOSSE’S', w / 2, 74, 420, 78, '#25e0ff'); neonText(g, 'BOWL-O-RAMA', w / 2, 180, 900, 150, '#ff2f8e', '#ffe6f4');
      for (const sx of [310, w - 310]) { g.save(); g.translate(sx, 200); g.rotate(sx < w / 2 ? -0.2 : 0.2); g.shadowColor = '#ffd23f'; g.shadowBlur = 30; g.strokeStyle = '#ffe98a'; g.lineWidth = 9; g.beginPath(); g.moveTo(-20, 120); g.bezierCurveTo(-60, 40, -50, 20, -18, -50); g.bezierCurveTo(-8, -75, -34, -90, -30, -118); g.bezierCurveTo(-20, -150, 20, -150, 30, -118); g.bezierCurveTo(34, -90, 8, -75, 18, -50); g.bezierCurveTo(50, 20, 60, 40, 20, 120); g.closePath(); g.stroke(); g.strokeStyle = '#ff5a5a'; g.shadowColor = '#ff2f2f'; for (const y of [-62, -46]) { g.beginPath(); g.moveTo(-15, y); g.lineTo(15, y); g.stroke(); } g.restore(); }
      g.shadowBlur = 0;
    });
    pit(k, v, { side: paint({ roughness: 0.4 }), h: 1.5 });
    const mm = new T.MeshStandardMaterial({ map: mural, emissive: 0xffffff, emissiveMap: mural, emissiveIntensity: 0.8, roughness: 0.6 }), q = new T.Mesh(new T.PlaneGeometry(9.0, 1.72), mm); q.position.set(0, 1.62, -17.45); v.add(q); v.sign = mm;
    k.box(chrome, 9.1, 0.05, 0.08, 0, 0.75, -17.44); k.box(chrome, 9.1, 0.05, 0.08, 0, 2.5, -17.44);
    // walls with neon, ceiling with chevrons
    const wall = surface('brick', { c1: '#2a1f4e', c2: '#3b2a68', k: [0.42, 0.16], rough: 0.7, bump: 0.004 });
    for (const s of [-1, 1]) {
      k.box(wall, 0.3, 5, 32, s * 6.9, 2.2, -5.6, { flat: true });
      k.box(dark, 2.4, 0.5, 21.4, s * 5.7, -0.05, -10.7, { flat: true });
      stands(k, v, surface('plain', { c1: '#3a2b6e', rough: 0.6 }), s, { x: 4.6, z0: -1, z1: -15, rows: 3, rise: 0.36, depth: 0.72 });
      for (let i = 0; i < 6; i++) { const z = -1 - i * 3; k.tube(glow(['#ff2f8e', '#25c8ff', '#ffd23f'][i % 3], 3.2), [[s * 6.72, 2.1, z], [s * 6.72, 2.9, z - 1], [s * 6.72, 2.1, z - 2]], 0.025, { n: 2, k: 6 }); }
      // a neon ball with flames
      k.torus(glow('#25c8ff', 3), 0.55, 0.03, s * 6.7, 3.5, 3, { r: [0, PI / 2, 0] }); for (const [a, b] of [[-0.12, 0.2], [0.1, 0.25], [0.02, 0.05]]) k.ball(glow('#25c8ff', 3), 0.05, s * 6.7, 3.5 + b, 3 + a);
      for (let i = 0; i < 3; i++) k.tube(glow('#ff5a1f', 3), [[s * 6.7, 3.95 - i * 0.4, 3.4], [s * 6.7, 4.0 - i * 0.4, 4.1], [s * 6.7, 3.75 - i * 0.4, 4.6 - i * 0.1]], 0.024, { k: 6 });
    }
    k.box(dark, 14, 0.2, 32, 0, 4.6, -5.6, { flat: true });
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.box(glow(i % 2 ? '#9a5cff' : '#ff2f8e', 1.7), 2.1, 0.03, 0.06, s * 0.95, 4.47, 4 - i * 2.4 - 0.55, { r: [0, s * 0.55, 0], flat: true });
    k.box(wall, 14, 5, 0.3, 0, 2.2, 10.3, { flat: true });
    // lounge: sofas, tables with nachos, shoe shelf, screens
    for (const s of [-1, 1]) {
      const X = s * 2.9;
      k.box(pl, 1.9, 0.42, 0.7, X, 0.24, 6.1, { c: '#c2255c', b: 0.09 }); k.box(pl, 1.9, 0.62, 0.22, X, 0.66, 6.5, { c: '#d6336c', b: 0.09 }); for (const q of [-1, 1]) k.box(pl, 0.2, 0.55, 0.75, X + q * 1.0, 0.36, 6.1, { c: '#a61e4d', b: 0.08 });
      k.cyl(chrome, 0.03, 0.22, 0.6, X, 0.3, 5.2); k.cyl(pl, 0.42, 0.42, 0.04, X, 0.62, 5.2, { c: '#ffd23f', n: 32 });
      k.cyl(pl, 0.13, 0.09, 0.07, X + 0.1, 0.68, 5.25, { c: '#e8364f' }); const r = rnd(4 + s); for (let i = 0; i < 26; i++) k.cone(pl, 0.03, 0.008, X + 0.1 + r(-0.09, 0.09), 0.72 + r(0, 0.05), 5.25 + r(-0.09, 0.09), { n: 3, c: '#ffb52e', r: [r(-1, 1), r(0, 6), r(-1, 1)] });
      k.cyl(pl, 0.045, 0.035, 0.15, X - 0.2, 0.71, 5.1, { c: '#fff' }); k.cyl(pl, 0.005, 0.005, 0.2, X - 0.19, 0.83, 5.1, { c: '#ff2f8e', r: [0, 0, -0.2] });
    }
    for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { const x = -2 + i * 0.5, y = 0.5 + r * 0.45; k.box(pl, 0.46, 0.03, 0.4, x, y, 10.0, { c: '#5b3a1e' }); if ((i * 7 + r * 3) % 5) for (const q of [-0.08, 0.08]) { k.ball(pl, 0.06, x + q, y + 0.06, 9.95, { s: [0.75, 0.7, 1.9], c: ['#e8364f', '#2f6fd8', '#f5f0e6'][(i + r) % 3], n: 12 }); k.box(pl, 0.08, 0.02, 0.24, x + q, y + 0.025, 9.95, { c: '#222' }); } }
    v.screens(k, [[-1.76, 3.05, 0.6], [1.76, 3.05, 0.6]]);
    ballReturn(k, v);
    // the mirror ball
    const mb = new T.Mesh(new T.IcosahedronGeometry(0.34, 6), new T.MeshStandardMaterial({ metalness: 1, roughness: 0.08, flatShading: true, color: '#ffffff', envMapIntensity: 2.2 })); mb.position.set(0, 3.75, -4.2); v.add(mb); k.cyl(chrome, 0.012, 0.012, 0.6, 0, 4.3, -4.2); halo(v, 0, 3.75, -4.2, 1.6, '#bcd6ff', 0.3);
    v.anim((t) => { mb.rotation.y = t * 0.5; });
    const bm = ['#ff2f8e', '#25c8ff', '#ffd23f', '#7dff6a'].map((c, i) => beam(v, (i - 1.5) * 1.8, 4.4, -7.5, 0, 0, -12, 0.75, c, 0.1));
    v.anim((t) => bm.forEach((b, i) => { b.lookAt(Math.sin(t * 0.6 + i * 1.7) * 3.4, 0, -11 + Math.cos(t * 0.45 + i) * 4.5); }));
    audience(v, [[-4.4, 0, 5.4, 2.7], [4.4, 0, 5.6, -2.8], [-1.4, 0, 7.4], [0.2, 0, 7.7], [1.5, 0, 7.3], [-2.9, 0, 7.4], [3.1, 0, 7.6], [4.6, 0, 7.5], [-4.5, 0, 7.8]]);
  },
};

// --- S/S Gutterball: a sunny deck that will not keep still ----------------------
const ship = {
  lane: { style: 'dark', c1: '#a8743e', c2: '#d6a566', mark: '#17408b', gloss: 0.5, blur: 2.2 }, capColor: '#f4efe2', bar: '#17408b', gutter: { kind: 'wood', c1: '#6b4423', c2: '#8a5a30', k: [0.08, 2], metal: 0 },
  env: { sky: 0x9fd0ff, ground: 0x4a6a7a, panels: [[6, 9, 4, 5, 5, 0xfff2d0, 5]] }, envK: 0.6,
  sun: { c: '#fff0d2', k: 2.5, p: [4.5, 9, 5] }, rim: '#6fb0e0', fog: ['#a9d3ec', 0.003], bloom: 0.14,
  lights: [['#ffd9a0', 8, 0, 2.2, 1.5, 6]],
  build(k, v) {
    const S = sky(v, `float h = d.y; c = mix(vec3(.62, .82, .95), vec3(.09, .33, .72), smoothstep(0., .6, h)); vec3 sn = normalize(vec3(.45, .5, -.74)); float s = max(0., dot(d, sn)); c += vec3(1., .85, .55) * (pow(s, 300.) * 6. + pow(s, 12.) * .25);
      if (h > .0) { vec2 p = d.xz / (h + .12); float n = fbm(vec3(p * .9 + uTime * .012, 1.)); float cl = smoothstep(.5, .72, n) * smoothstep(.02, .2, h); c = mix(c, mix(vec3(.72, .8, .9), vec3(1.), fbm(vec3(p * 1.8 + .3, 4.))), cl * .9); }`);
    const out = new T.Group(); v.add(out); out.add(S);
    const wm = surface('water', { c1: '#0d5f8f', c2: '#27a3bd', k: [0.42, 1], rough: 0.16, bump: 0.09 });
    const sea = new T.Mesh(new T.PlaneGeometry(320, 320).rotateX(-PI / 2), wm.clone()); sea.material.onBeforeCompile = wm.onBeforeCompile; sea.material.customProgramCacheKey = wm.customProgramCacheKey; sea.material.vertexColors = false; sea.position.y = -4.2; out.add(sea);
    // an island with a palm and a lighthouse on the horizon
    const isl = new T.Group(); isl.position.set(-34, -4.4, -58); out.add(isl); const I = v.kit(), pl = paint({ roughness: 0.6 });
    I.ball(surface('rock', { c1: '#c9b27a', c2: '#e8d6a0', k: [0.4, 1], bump: 0.05 }), 9, 0, -2, 0, { s: [1.4, 0.4, 1] }); I.ball(surface('rock', { c1: '#2f7a3a', c2: '#56a64a', k: [0.8, 1], bump: 0.1 }), 5, -2, 0.6, 0, { s: [1.3, 0.55, 1] }); for (let i = 0; i < 6; i++) I.cyl(pl, 1.0 - i * 0.09, 1.09 - i * 0.09, 1.3, 5, 2 + i * 1.3, 0, { c: i % 2 ? '#e8364f' : '#fff' }); I.cyl(glow('#fff2b0', 3), 0.5, 0.5, 0.8, 5, 10.2, 0); I.cone(pl, 0.8, 0.9, 5, 11.1, 0, { c: '#e8364f' }); I.build(isl);
    v.anim((t, dt, st) => { out.rotation.z = -(st.tilt || 0) * 6.5; out.rotation.x = Math.sin(t * 0.5) * 0.008; });
    const deck = surface('wood', { c1: '#a87a48', c2: '#c99c66', k: [0.14, 2.6], rough: 0.6 }), dark = surface('wood', { c1: '#5a3419', c2: '#7d4c26', k: [0.2, 2.2], rough: 0.55 }), white = paint({ roughness: 0.5 }), brass = paint({ metalness: 1, roughness: 0.25 }), rope = surface('cloth', { c1: '#c9ae7c', c2: '#a88a55', rough: 0.95 });
    floors(k, deck, deck, { w: 5.4, back: 9.5 });
    for (const s of [-1, 1]) {
      stands(k, v, dark, s, { x: 2.5, z0: -2.5, z1: -14.5, rows: 2, rise: 0.4, depth: 0.85, gap: 0.8 });
      // bulwark with posts, rail and life buoys
      k.box(white, 0.16, 1.0, 30.6, s * 5.35, 0.45, -5.8, { c: '#f6f2e6' }); k.box(dark, 0.32, 0.09, 30.6, s * 5.35, 1.0, -5.8); k.box(white, 0.18, 0.16, 30.6, s * 5.35, 0.62, -5.8, { c: '#17408b' });
      for (let i = 0; i < 6; i++) { const z = 6 - i * 4.4; k.torus(white, 0.3, 0.085, s * 5.2, 1.45, z, { r: [0, PI / 2, 0], c: '#ffffff' }); for (let q = 0; q < 4; q++) k.torus(white, 0.3, 0.089, s * 5.2, 1.45, z, { r: [q * PI / 2 + 0.2, PI / 2, 0], arc: 0.62, n: 10, c: '#e8364f' }); k.cyl(dark, 0.05, 0.05, 1.5, s * 5.32, 1.4, z); }
      // masts, yards, sails, shrouds
      const mx = s * 4.4, mz = -8.5;
      k.cyl(dark, 0.13, 0.2, 12, mx, 6, mz); k.cyl(dark, 0.07, 0.07, 5.6, mx, 8.6, mz + 0.2, { r: [0, 0, PI / 2] }); k.cyl(dark, 0.07, 0.07, 5.8, mx, 4.7, mz + 0.2, { r: [0, 0, PI / 2] });
      banner(v, canvasTex(256, 256, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f7f1df' : '#ece2c8'; g.fillRect(i * 32, 0, 32, 256); } g.fillStyle = '#d8403a'; g.beginPath(); g.arc(128, 128, 62, 0, 7); g.fill(); g.fillStyle = '#f7f1df'; for (const [a, b] of [[-20, -20], [14, -28], [-4, 6]]) { g.beginPath(); g.arc(128 + a, 128 + b, 11, 0, 7); g.fill(); } }), 5.0, 3.7, mx, 6.7, mz + 0.45, { amp: 0.16 });
      for (let i = -3; i <= 3; i++) k.tube(rope, [[s * 5.3, 1.05, mz + i * 0.5], [mx + s * 0.1, 8.2, mz + i * 0.05]], 0.018, { n: 3, k: 5 }); for (let j = 1; j < 9; j++) { const u = j / 10; k.tube(rope, [[s * 5.3 + (mx - s * 5.2) * u, 1.05 + 7.15 * u, mz - 1.5 * (1 - u)], [s * 5.3 + (mx - s * 5.2) * u, 1.05 + 7.15 * u, mz + 1.5 * (1 - u)]], 0.012, { n: 2, k: 5 }); }
      // cannon, barrels, crates
      k.at(s * 4.2, 0, 1.4, -s * PI / 2, () => { k.lathe(paint({ metalness: 0.6, roughness: 0.45 }), [[0, 0], [0.13, 0.02], [0.15, 0.1], [0.14, 0.5], [0.11, 1.0], [0.13, 1.04], [0.13, 1.1], [0.07, 1.1], [0.06, 0.9]], 0, 0.5, -0.5, { r: [PI / 2 - 0.12, 0, 0], c: '#2b2f38' }); k.box(dark, 0.4, 0.26, 0.8, 0, 0.26, -0.2); for (const [a, b] of [[-0.24, 0.1], [0.24, 0.1], [-0.24, -0.45], [0.24, -0.45]]) k.cyl(dark, 0.14, 0.14, 0.08, a, 0.14, b, { r: [0, 0, PI / 2] }); });
      for (const [x, z, h] of [[4.6, 3.6, 0.8], [3.9, 4.0, 0.8], [4.5, 4.4, 0.8]]) { k.lathe(dark, [[0.22, 0], [0.29, 0.2], [0.31, 0.4], [0.29, 0.6], [0.22, 0.8], [0, 0.8]], s * x, 0, z); for (const y of [0.14, 0.62]) k.torus(brass, 0.275, 0.018, s * x, y, z, { r: [PI / 2, 0, 0], c: '#c9a24a' }); }
    }
    // the poop deck above the pins
    const sign = canvasTex(1024, 512, (g, w, h) => { g.fillStyle = '#12305e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8c25a'; g.lineWidth = 16; g.strokeRect(22, 22, w - 44, h - 44); g.lineWidth = 4; g.strokeRect(44, 44, w - 88, h - 88); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffe9a8'; g.font = '92px "Lilita One"'; g.fillText('S/S', w / 2, 130); g.font = '150px "Lilita One"'; g.fillText('GUTTERBALL', w / 2, 262); g.font = '44px "Lilita One"'; g.fillStyle = '#9fd0ff'; g.fillText('★  ROLLING SINCE 1884  ★', w / 2, 400); });
    pit(k, v, { side: dark, front: dark, tex: sign, w: 2.4, h: 1.25, emissive: 0.25, curtain: '#10202c' });
    k.box(dark, 10.6, 0.16, 3.6, 0, 2.2, -19.1); for (const s of [-1, 1]) { k.box(surface('wood', { c1: '#7d4c26', c2: '#a0683a', k: [0.22, 2], dir: 'x' }), 4.1, 2.3, 0.14, s * 3.25, 1.0, -17.7, { b: 0.01 }); for (const x of [2.2, 4.1]) { k.torus(brass, 0.3, 0.05, s * x, 1.25, -17.6, { c: '#d9b04a' }); k.cyl(glow('#ffdf9a', 1.6), 0.28, 0.28, 0.02, s * x, 1.25, -17.62, { r: [PI / 2, 0, 0] }); } }
    for (let i = -10; i <= 10; i++) k.lathe(white, [[0.05, 0], [0.03, 0.08], [0.06, 0.3], [0.03, 0.55], [0.05, 0.62]], i * 0.5, 2.28, -17.5, { n: 10, c: '#f6f2e6' }); k.box(dark, 10.6, 0.08, 0.16, 0, 2.94, -17.5);
    const wheel = new T.Group(); wheel.position.set(0, 3.35, -17.9); v.add(wheel); const W = v.kit(); W.torus(dark, 0.55, 0.05, 0, 0, 0); W.torus(brass, 0.4, 0.02, 0, 0, 0, { c: '#d9b04a' }); for (let i = 0; i < 8; i++) W.cyl(dark, 0.022, 0.03, 0.75, Math.cos(i * PI / 4) * 0.38, Math.sin(i * PI / 4) * 0.38, 0, { r: [0, 0, i * PI / 4 - PI / 2] }); W.cyl(brass, 0.1, 0.1, 0.12, 0, 0, 0, { r: [PI / 2, 0, 0], c: '#d9b04a' }); W.build(wheel); k.box(dark, 0.18, 1.1, 0.2, 0, 2.8, -18.1);
    // the lantern that shows the roll
    const lan = new T.Group(); lan.position.set(0, 3.5, -4.5); v.add(lan); const L = v.kit(); L.cyl(rope, 0.012, 0.012, 1.0, 0, -0.5, 0); L.cyl(brass, 0.05, 0.13, 0.09, 0, -1.04, 0, { c: '#d9b04a', n: 8 }); L.cyl(glow('#ffd27a', 3), 0.075, 0.075, 0.2, 0, -1.2, 0); for (let i = 0; i < 6; i++) L.cyl(brass, 0.008, 0.008, 0.24, Math.cos(i * 1.047) * 0.1, -1.2, Math.sin(i * 1.047) * 0.1, { c: '#d9b04a' }); L.cyl(brass, 0.13, 0.13, 0.04, 0, -1.33, 0, { c: '#d9b04a' }); L.build(lan); halo(lan, 0, -1.2, 0, 0.9, '#ffcf7a', 0.5); k.cyl(dark, 0.06, 0.06, 9, 0, 3.52, -4.5, { r: [0, 0, PI / 2] }); for (const s of [-1, 1]) k.cyl(dark, 0.09, 0.11, 3.6, s * 4.5, 1.75, -4.5);
    v.anim((t, dt, st) => { lan.rotation.z = -(st.tilt || 0) * 26; wheel.rotation.z = Math.sin(t * 0.4) * 0.8; });
    // signal flags
    const FL = ['#e8364f', '#ffd23f', '#2f6fd8', '#ffffff', '#38b04a']; for (const s of [-1, 1]) for (let i = 0; i < 14; i++) { const u = i / 14, x = s * (4.5 - 3.6 * u), y = 3.6 + 2.2 * u - Math.sin(u * PI) * 0.7, z = -4.5 - 13 * u; k.slab(paint({ roughness: 0.9, side: T.DoubleSide }), [[-0.16, 0], [0.16, 0], [0, -0.36]], 0.005, x, y, z, { c: FL[i % 5], bevel: 0, r: [0, s * 0.3, 0] }); }
    // gulls
    const gulls = []; for (let i = 0; i < 5; i++) { const g = new T.Group(), K = v.kit(); K.ball(white, 0.13, 0, 0, 0, { s: [0.7, 0.65, 1.9], c: '#ffffff' }); K.ball(white, 0.08, 0, 0.06, 0.24, { c: '#ffffff' }); K.cone(white, 0.025, 0.1, 0, 0.05, 0.35, { r: [PI / 2, 0, 0], c: '#ff9a2e' }); K.build(g); const w = [-1, 1].map((s) => { const q = new T.Group(), J = v.kit(); J.slab(white, [[0, -0.09], [0.35, -0.05], [0.72, -0.12], [0.4, 0.09], [0, 0.1]].map(([a, b]) => [a * s, b]), 0.012, 0, 0, 0, { r: [PI / 2, 0, 0], c: '#dfe6ee', bevel: 0 }); J.build(q); g.add(q); return q; }); v.add(g); gulls.push([g, w, i]); }
    v.anim((t) => { for (const [g, w, i] of gulls) { const a = t * (0.22 + i * 0.03) + i * 1.3, R = 7 + i * 1.7; g.position.set(Math.cos(a) * R, 5 + i * 0.6 + Math.sin(t + i) * 0.3, -9 + Math.sin(a) * R); g.rotation.set(0, -a, 0.2); const f = Math.sin(t * 7 + i * 2) * 0.5 * (Math.sin(t * 0.5 + i) > -0.2 ? 1 : 0.1); w[0].rotation.z = -f; w[1].rotation.z = f; } });
    ballReturn(k, v, { c1: '#6b4423', c2: '#d9b04a', balls: ['#123c6b', '#e8364f', '#f6f2e6'] });
    audience(v, [[-3.4, 0, 6.4], [-2.1, 0, 6.9], [-0.8, 0, 7.2], [0.7, 0, 7.0], [2.0, 0, 6.8], [3.3, 0, 6.3]]);
  },
};

// --- Frostbite Rink: aurora, igloos and very cold pins --------------------------
const ice = {
  lane: { style: 'ice', c1: '#8fd0ec', c2: '#e6f8ff', mark: '#1c6fb0', gloss: 1, blur: 0.9 }, capColor: '#f2fbff', bar: '#2f8fd8', gutter: { kind: 'ice', c1: '#4fa3cf', c2: '#a5dcf2', metal: 0, rough: 0.15 }, cap: undefined,
  env: { sky: 0x2f5a8a, ground: 0x8fb8d8, panels: [[0, 9, -8, 16, 3, 0x5affc0, 3], [6, 6, 5, 4, 4, 0xcfe6ff, 4]] }, envK: 0.6,
  sun: { c: '#cfe0ff', k: 1.25, p: [-3, 9, 4] }, spotK: 3.5, rim: '#5fb0d0', fog: ['#16324f', 0.014], bloom: 0.2,
  lights: [['#ffb060', 7, -2.9, 1.2, 1.0, 7], ['#ffb060', 7, 3.1, 1.2, -4, 7], ['#7affd2', 16, 0, 5, -12, 16]],
  build(k, v) {
    sky(v, `c = mix(vec3(.05, .13, .26), vec3(.006, .018, .06), smoothstep(-.05, .5, d.y)); c += stars(d, 90.) * vec3(.9, .95, 1.) * smoothstep(0., .2, d.y); 
      if (d.y > 0.) { vec2 p = d.xz / (d.y + .18); for (int i = 0; i < 3; i++) { float f = float(i); float x = p.x * .8 + sin(p.y * .9 + uTime * .11 + f * 2.) * .7 + f * 1.3 - 1.3; float b = exp(-abs(x + vnoise(vec3(p.y * 1.4, uTime * .16, f)) * 1.4 - .7) * 4.2); float r = .55 + .45 * vnoise(vec3(p.x * 9. + p.y * 3., uTime * .7, f)); c += b * r * mix(vec3(.08, .95, .5), vec3(.5, .2, .9), smoothstep(.2, .9, d.y + f * .15)) * smoothstep(0., .25, d.y) * .62; } }`);
    const snow = surface('snow', { c1: '#cfe2f2', c2: '#f7fcff', rough: 0.85, bump: 0.03 }), icem = surface('ice', { c1: '#7cc3e6', c2: '#d8f3ff', rough: 0.14, bump: 0.02 }), wood = surface('wood', { c1: '#5f3d22', c2: '#7f5532', k: [0.12, 1.5], rough: 0.7 }), pl = paint({ roughness: 0.6 });
    // the approach is packed snow, the land rolls away on both sides
    k.box(surface('ice', { c1: '#a8d8ee', c2: '#eefaff', rough: 0.3, bump: 0.01 }), 6, 0.4, 5, 0, -0.2, 2.5, { flat: true });
    const g = new T.PlaneGeometry(70, 70, 90, 90).rotateX(-PI / 2), a = g.attributes.position, r = rnd(3); const hills = Array.from({ length: 26 }, () => [r(-32, 32), r(-34, 26), r(2, 7), r(0.6, 2.8)]);
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i); let y = -0.06; for (const [hx, hz, hr, hh] of hills) y += hh * Math.exp(-(((x - hx) ** 2 + (z - hz) ** 2) / (hr * hr))); const near = Math.max(0, 1 - Math.max(0, Math.abs(x) - 5) / 4) * (z > -24 && z < 11 ? 1 : 0); y = y * (1 - near) - 0.05 * near; if (Math.abs(x) < 1.6 && z < 1 && z > -21.5) y = -0.6; a.setXYZ(i, x, y, z); }
    g.computeVertexNormals(); g.setAttribute('color', new T.BufferAttribute(new Float32Array(a.count * 3).fill(1), 3)); const land = new T.Mesh(g, snow); land.position.z = -5; land.receiveShadow = true; v.add(land);
    for (const s of [-1, 1]) {
      k.box(snow, 1.6, 0.3, 21.6, s * (EDGE + 0.8), -0.16, -10.8, { b: 0.05 });
      stands(k, v, icem, s, { x: 2.7, z0: -2.5, z1: -14, rows: 3, rise: 0.34, depth: 0.8, gap: 0.78 });
      for (let i = 0; i < 40; i++) k.ball(snow, r(0.12, 0.3), s * r(2.35, 2.7), 0, -0.6 - i * 0.5, { s: [1, 0.6, 1.2], n: 10 });
      // spruces with snow on their branches
      for (let i = 0; i < 11; i++) { const x = s * r(6.8, 13), z = r(-26, 6), h = r(2.6, 5.2); k.cyl(wood, 0.09, 0.14, 0.8, x, 0.3, z); for (let q = 0; q < 5; q++) { const u = q / 5, R = (1 - u) * h * 0.26 + 0.1; k.cone(pl, R, h * 0.3, x, 0.6 + h * (0.12 + u * 0.8), z, { c: q % 2 ? '#1f5a46' : '#25684f', n: 11 }); k.cone(snow, R * 0.86, h * 0.22, x, 0.68 + h * (0.15 + u * 0.8), z, { n: 11 }); } }
      // string lights
      for (let i = 0; i < 5; i++) { const z = 2 - i * 4.4; k.cyl(wood, 0.05, 0.06, 3.2, s * 2.45, 1.5, z); k.ball(snow, 0.09, s * 2.45, 3.12, z, { s: [1, 0.6, 1] }); if (i < 4) { const pts = Array.from({ length: 9 }, (_, q) => [s * 2.45, 3.05 - Math.sin((q / 8) * PI) * 0.5, z - q * 0.55]); k.tube(pl, pts, 0.008, { c: '#223', k: 5 }); pts.forEach(([x, y, zz], q) => { if (q && q < 8) k.ball(glow(['#ff5a4f', '#ffd23f', '#5affc0', '#5ab8ff'][q % 4], 3), 0.045, x, y - 0.06, zz, { n: 10 }); }); } }
    }
    // igloos, an ice bear, a snowman bowling
    for (const [x, z, R] of [[-8.6, -8, 1.9], [8.8, -15, 2.2], [-7.6, 3.5, 1.6]]) { for (let q = 0; q < 7; q++) { const y0 = Math.sin((q / 7) * PI / 2) * R, rr = Math.cos((q / 7) * PI / 2) * R, n = Math.max(4, Math.round(rr * 7)); for (let i = 0; i < n; i++) { const A = ((i + (q % 2) * 0.5) / n) * 2 * PI; k.box(icem, (2 * PI * rr) / n - 0.03, R * 0.2, 0.22, x + Math.cos(A) * rr, y0 + R * 0.1, z + Math.sin(A) * rr, { r: [0, -A + PI / 2, 0], b: 0.03 }); } } k.at(x, 0, z, Math.atan2(-x, -6 - z), () => { k.torus(icem, 0.55, 0.16, 0, 0.35, R + 0.25, {}); k.cyl(glow('#ffb35a', 1.6), 0.5, 0.5, 0.04, 0, 0.35, R + 0.1, { r: [PI / 2, 0, 0] }); }); }
    k.at(3.6, 0, 3.4, -2.2, () => { k.ball(snow, 0.42, 0, 0.36, 0); k.ball(snow, 0.3, 0, 0.9, 0); k.ball(snow, 0.21, 0, 1.28, 0); for (const s of [-1, 1]) { k.ball(pl, 0.026, s * 0.07, 1.33, 0.19, { c: '#111' }); k.tube(wood, [[s * 0.26, 1.0, 0], [s * 0.55, 1.2, 0.15], [s * 0.7, 1.2 + (s > 0 ? 0.25 : -0.3), 0.3]], 0.02); } k.cone(pl, 0.04, 0.24, 0, 1.27, 0.31, { r: [PI / 2, 0, 0], c: '#ff8a2a' }); k.torus(pl, 0.21, 0.05, 0, 1.1, 0, { r: [PI / 2, 0, 0], c: '#e8364f' }); k.cyl(pl, 0.17, 0.17, 0.22, 0, 1.55, 0, { c: '#222831' }); k.cyl(pl, 0.28, 0.28, 0.025, 0, 1.45, 0, { c: '#222831' }); k.ball(pl, 0.1085, -0.72, 0.9, 0.36, { c: '#2f8fd8', n: 24 }); });
    // braziers
    for (const [x, z] of [[-2.9, 1.0], [3.1, -4]]) { k.cyl(paint({ metalness: 0.7, roughness: 0.5 }), 0.26, 0.16, 0.26, x, 0.62, z, { c: '#3a3f4a' }); for (let i = 0; i < 3; i++) k.cyl(pl, 0.02, 0.025, 0.7, x + Math.cos(i * 2.1) * 0.17, 0.3, z + Math.sin(i * 2.1) * 0.17, { c: '#2b2f38', r: [Math.sin(i * 2.1) * -0.2, 0, Math.cos(i * 2.1) * 0.2] }); flame(v, x, 0.68, z, 0.75); halo(v, x, 1, z, 2.2, '#ff8a3a', 0.35); }
    // the gate of ice over the pins
    const sign = canvasTex(1024, 512, (q, w, h) => { const s = q.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#bdeaff'); s.addColorStop(1, '#3c8fc4'); q.fillStyle = s; q.fillRect(0, 0, w, h); q.globalAlpha = 0.35; q.strokeStyle = '#fff'; const z = rnd(8); for (let i = 0; i < 26; i++) { q.beginPath(); let x = z(0, w), y = z(0, h); q.moveTo(x, y); for (let j = 0; j < 4; j++) q.lineTo((x += z(-90, 90)), (y += z(-60, 60))); q.lineWidth = z(1, 4); q.stroke(); } q.globalAlpha = 1; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineJoin = 'round'; for (const [t, y, f] of [['FROSTBITE', 190, 170], ['RINK', 350, 150]]) { q.font = `${f}px "Lilita One"`; q.lineWidth = 26; q.strokeStyle = '#0f4f80'; q.strokeText(t, w / 2, y); q.fillStyle = '#ffffff'; q.fillText(t, w / 2, y); } q.fillStyle = '#f7fdff'; for (let i = 0; i < 40; i++) { const x = i * 27, l = 20 + ((i * 37) % 50); q.beginPath(); q.moveTo(x, 0); q.lineTo(x + 26, 0); q.lineTo(x + 13, l); q.fill(); } });
    pit(k, v, { side: icem, front: icem, tex: sign, w: 2.5, h: 1.3, emissive: 0.45, curtain: '#0c2338' });
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.box(icem, 0.55 - i * 0.05, 0.42, 0.6, s * (1.5 - i * i * 0.012), 0.2 + i * 0.4, -17.7, { b: 0.05, r: [0, 0, s * 0.03 * i] });
    for (let i = 0; i < 9; i++) { const u = (i - 4) / 4; k.cone(icem, 0.14, 0.7 + 0.7 * (1 - u * u), u * 1.35, 2.35 + 0.35 * (1 - u * u), -17.7, { n: 6 }); } for (let i = 0; i < 22; i++) k.cone(icem, 0.03, 0.12 + ((i * 7) % 5) * 0.04, -1.2 + i * 0.114, 0.7, -17.44, { n: 6, r: [PI, 0, 0] });
    ballReturn(k, v, { c1: '#5fb4da', c2: '#ffffff', balls: ['#111827', '#8fe3ff', '#e8364f'] });
    specks(v, 700, { size: 0.045, vel: [0.12, -0.55, 0.1], box: [18, 7, 30], sway: 0.25 });
    audience(v, [[-3.0, 0, 6.2], [-1.7, 0, 6.8], [-0.4, 0, 7.0], [1.0, 0, 6.9], [2.4, 0, 6.5]]);
  },
};

// --- Tranquility Lanes: one sixth of the gravity ----------------------------------
const moon = {
  lane: { style: 'metal', c1: '#56607a', c2: '#79849f', mark: '#59e6ff', glow: '#35d6ff', gloss: 0.7, blur: 2 }, capColor: '#c9cfdd', capGlow: '#35d6ff', bar: '#ff8a2a', gutter: { kind: 'metal', c1: '#454d61', c2: '#363d4e', k: [0.235, 1.2], metal: 0.7, rough: 0.4 },
  env: { sky: 0x1a1f33, ground: 0x6a6a72, panels: [[6, 5, 6, 3, 3, 0xffffff, 12], [-6, 5, -8, 4, 4, 0x4f8fff, 2]] }, envK: 0.65,
  sun: { c: '#fff8ea', k: 2.6, p: [5.5, 7, 5] }, rim: '#4f98d0', fog: null, bloom: 0.22,
  lights: [['#35d6ff', 5, -1.8, 1.4, -4, 7], ['#ff8a2a', 5, 1.8, 1.6, 1, 7]],
  build(k, v) {
    sky(v, `c = vec3(.004, .005, .012); c += stars(d, 70.) + stars(d.zxy, 130.) * .7; float mw = exp(-pow(dot(d, normalize(vec3(.4, .7, .5))) * 3.6, 2.)); c += mw * vec3(.16, .13, .24) * fbm(d * 5.) * 1.1;
      vec3 sn = normalize(vec3(.72, .5, -.25)); float s = dot(d, sn); c += vec3(1., .95, .85) * smoothstep(.9992, .9996, s) * 30. + vec3(1., .9, .7) * pow(max(0., s), 90.) * .6;`);
    const dust = surface('dust', { c1: '#77787f', c2: '#a3a4aa', rough: 0.98, bump: 0.035 }), hull = surface('metal', { c1: '#dfe3ee', c2: '#c3c9d8', k: [0.6, 0.6], rough: 0.42, metal: 0.35 }), dk = paint({ metalness: 0.5, roughness: 0.45 }), pl = paint({ roughness: 0.4 }), org = '#ff8a2a';
    const g = new T.PlaneGeometry(110, 110, 120, 120).rotateX(-PI / 2), a = g.attributes.position, r = rnd(21); const cr = Array.from({ length: 34 }, () => [r(-50, 50), r(-50, 34), r(1.2, 6.5)]);
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i), R = Math.hypot(x * 1.3, z); let y = Math.max(0, R - 26) ** 1.4 * 0.035 + Math.sin(x * 0.4) * Math.cos(z * 0.33) * 0.22; for (const [cx, cz, c] of cr) { const d = Math.hypot(x - cx, z - cz) / c; if (d < 1.7) y += c * 0.16 * (d < 1 ? d * d * 1.5 - 1 : 0.5 * Math.exp(-(((d - 1) * 4) ** 2))); } const n = Math.min(1, Math.max(0, (Math.max(Math.abs(x) - 3.6, 0) + Math.max(0, z - 9, -24 - z)) / 3)); y = y * n - 0.05; if (Math.abs(x) < 1.7 && z < 2 && z > -23) y = -0.6; a.setXYZ(i, x, y, z); }
    g.computeVertexNormals(); g.setAttribute('color', new T.BufferAttribute(new Float32Array(a.count * 3).fill(1), 3)); const land = new T.Mesh(g, dust); land.receiveShadow = true; v.add(land);
    // the blue marble
    const earth = new T.Mesh(new T.SphereGeometry(7.5, 48, 32), new ShaderMat({ uniforms: { uTime: shared.time }, vertexShader: 'varying vec3 vN, vP; void main(){ vP = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 vN, vP; uniform float uTime; float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); } float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); } float fb(vec3 p){ return vn(p)*.5+vn(p*2.1)*.27+vn(p*4.3)*.15+vn(p*9.)*.08; }
      void main(){ vec3 p = normalize(vP) * 2.2; float l = fb(p + 11.); vec3 c = mix(vec3(.02, .1, .36), vec3(.04, .3, .55), smoothstep(.35, .52, l)); c = mix(c, mix(vec3(.12, .34, .1), vec3(.5, .42, .22), smoothstep(.55, .7, l)), smoothstep(.515, .53, l)); c = mix(c, vec3(.95), smoothstep(1.75, 1.95, abs(p.y) + l * .3)); float cl = smoothstep(.5, .68, fb(p * 1.6 + vec3(uTime * .01, 0., 3.))); c = mix(c, vec3(1.), cl * .9); float lit = smoothstep(-.12, .5, dot(vN, normalize(vec3(.75, .4, .5)))); float rim = pow(1. - abs(vN.z), 3.); gl_FragColor = vec4(c * lit * 1.35 + vec3(.2, .5, 1.) * rim * lit * .8, 1.);       }` })); earth.position.set(-19, 19, -62); v.add(earth); v.anim((t) => { earth.rotation.y = t * 0.01; });
    // platforms
    k.box(hull, 6.4, 0.4, 5.6, 0, -0.2, 2.8, { flat: true }); for (const s of [-1, 1]) { k.box(hull, 0.9, 0.3, 21.6, s * (EDGE + 0.45), -0.16, -10.8, { b: 0.02 }); k.box(glow('#ff8a2a', 1.8), 0.03, 0.02, 5.4, s * 3.16, 0.005, 2.8, { flat: true }); }
    for (const s of [-1, 1]) {
      stands(k, v, hull, s, { x: 2.5, z0: -3, z1: -13.5, rows: 2, rise: 0.4, depth: 0.85, gap: 0.85 });
      for (let i = 0; i < 6; i++) { const z = 0 - i * 3.6; k.cyl(dk, 0.03, 0.05, 2.7, s * 1.95, 1.3, z, { c: '#8d93a8' }); k.box(dk, 0.34, 0.06, 0.16, s * 1.82, 2.66, z, { c: '#c9cfdd' }); k.box(glow('#cfeaff', 3), 0.26, 0.01, 0.1, s * 1.8, 2.62, z, { flat: true }); }
      // domes and tunnels of the base
      const X = s * 9.5, Z = -14; k.ball(hull, 3, X, -0.2, Z, { n: 40, s: [1, 0.86, 1] }); k.torus(dk, 3.02, 0.12, X, 0.1, Z, { r: [PI / 2, 0, 0], c: org, n: 60 }); for (let i = 0; i < 5; i++) { const A = -s * 0.2 + (s > 0 ? PI : 0) + (i - 2) * 0.42; k.ball(glow('#ffdf9a', 1.8), 0.28, X + Math.cos(A) * 2.82, 0.95, Z + Math.sin(A) * 2.82, { n: 16 }); k.torus(dk, 0.32, 0.06, X + Math.cos(A) * 2.9, 0.97, Z + Math.sin(A) * 2.9, { r: [0, PI / 2 - A, 0], c: '#8d93a8' }); } k.cyl(hull, 0.9, 0.9, 5, X - s * 1.0, 0.55, Z + 5, { r: [PI / 2, 0, 0], n: 28 }); for (let i = 0; i < 5; i++) k.torus(dk, 0.92, 0.05, X - s, 0.55, Z + 3 + i, { c: '#8d93a8' });
      k.ball(paint({ roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.25 }), 1.6, X - s, 0.2, Z + 8.6, { n: 32, c: '#9fe8ff' }); for (let i = 0; i < 9; i++) { const A = i * 0.7; k.cone(pl, 0.16, r(0.5, 1), X - s + Math.cos(A) * 0.8, 0.5, Z + 8.6 + Math.sin(A) * 0.8, { c: i % 2 ? '#3fae5a' : '#6fd06a', n: 7 }); }
      for (let i = 0; i < 24; i++) { const x = s * r(5.2, 16), z = r(-26, 8); k.add(surface('rock', { c1: '#6f7078', c2: '#94959c', k: [2.2, 1], bump: 0.02 }), new T.DodecahedronGeometry(r(0.12, 0.55), 1), x, 0, z, { r: [r(0, 6), r(0, 6), 0], s: [1, 0.7, 1.2] }); }
    }
    // dish, rover, flag, lander, rocket
    const dish = new T.Group(); dish.position.set(-6.2, 3.1, -4); v.add(dish); const D = v.kit(); D.lathe(paint({ roughness: 0.4, side: T.DoubleSide }), [[0.05, 0], [0.5, 0.09], [0.95, 0.32], [1.25, 0.62], [1.27, 0.6], [0.95, 0.28], [0.5, 0.05]], 0, 0, 0, { r: [PI / 2, 0, 0], c: '#eef1f8', n: 40 }); D.cyl(dk, 0.02, 0.02, 0.9, 0, 0, 0.5, { r: [PI / 2, 0, 0], c: '#8d93a8' }); D.ball(glow('#ff4a3a', 3), 0.06, 0, 0, 0.95); D.build(dish); k.cyl(dk, 0.1, 0.35, 3, -6.2, 1.5, -4.2, { c: '#8d93a8' }); v.anim((t) => { dish.rotation.set(-0.5, Math.sin(t * 0.15) * 1.2 + 0.5, 0); });
    k.at(5.3, 0, 2.4, -0.7, () => { k.box(pl, 1.1, 0.2, 1.9, 0, 0.5, 0, { c: '#e9ecf5', b: 0.05 }); for (const [x, z] of [[-0.65, -0.7], [0.65, -0.7], [-0.65, 0.7], [0.65, 0.7]]) { k.torus(dk, 0.27, 0.1, x, 0.32, z, { r: [0, PI / 2, 0], c: '#3a3f4a' }); k.cyl(dk, 0.12, 0.12, 0.16, x, 0.32, z, { r: [0, 0, PI / 2], c: org }); } for (const x of [-0.25, 0.25]) { k.box(pl, 0.4, 0.08, 0.4, x, 0.7, 0.1, { c: org, b: 0.03 }); k.box(pl, 0.4, 0.5, 0.07, x, 0.95, 0.32, { c: org, b: 0.03 }); } k.cyl(dk, 0.015, 0.015, 1.2, 0.45, 1.2, -0.7); k.lathe(paint({ roughness: 0.4, side: T.DoubleSide }), [[0.02, 0], [0.18, 0.04], [0.28, 0.14]], 0.45, 1.8, -0.7, { r: [-0.8, 0, 0] }); });
    banner(v, canvasTex(256, 160, (q, w, h) => { q.fillStyle = '#ff8a2a'; q.fillRect(0, 0, w, h); q.fillStyle = '#fff'; q.font = '120px "Lilita One"'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.beginPath(); q.arc(w / 2, h / 2, 62, 0, 7); q.fill(); q.fillStyle = '#ff8a2a'; for (const [x, y] of [[-20, -18], [16, -22], [-2, 10]]) { q.beginPath(); q.arc(w / 2 + x, h / 2 + y, 11, 0, 7); q.fill(); } }), 1.1, 0.7, 4.15, 2.3, -1.8, { amp: 0.02, pin: 'left', ry: -0.3 }); k.cyl(dk, 0.018, 0.018, 2.7, 3.62, 1.3, -1.65, { c: '#e9ecf5' });
    k.at(13, 0, -27, 0.3, () => { k.lathe(hull, [[0.9, 1.4], [1.25, 2.6], [1.3, 4.5], [1.0, 6.6], [0.4, 8.2], [0, 8.8]], 0, 0, 0, { n: 36 }); for (let i = 0; i < 4; i++) k.at(0, 0, 0, i * PI / 2, () => k.slab(dk, [[1.1, 1.6], [2.2, 0.1], [2.3, 0], [2.0, 1.8], [1.2, 3.2]], 0.1, 0, 0, -0.05, { c: org })); k.torus(dk, 0.42, 0.08, 0, 5.2, 1.18, { c: org }); k.ball(glow('#9fe8ff', 1.5), 0.36, 0, 5.2, 1.08); });
    const sign = canvasTex(1024, 512, (q, w, h) => { q.fillStyle = '#0c1226'; q.fillRect(0, 0, w, h); const z = rnd(5); q.fillStyle = '#fff'; for (let i = 0; i < 160; i++) q.fillRect(z(0, w), z(0, h), 2, 2); q.fillStyle = '#c9ccd8'; q.beginPath(); q.arc(w / 2, h + 330, 520, 0, 7); q.fill(); q.fillStyle = '#a9adbd'; for (const [x, y, R] of [[330, 440, 30], [520, 400, 22], [700, 450, 38]]) { q.beginPath(); q.ellipse(x, y, R, R * 0.4, 0, 0, 7); q.fill(); } neonText(q, 'TRANQUILITY', w / 2, 130, 880, 150, '#35d6ff'); neonText(q, 'LANES', w / 2, 272, 700, 130, '#ff8a2a', '#fff0dd'); });
    pit(k, v, { side: hull, front: hull, tex: sign, w: 2.5, h: 1.3, emissive: 0.8 });
    k.cyl(hull, 1.3, 1.3, 1.6, 0, 1.5, -20.7, { r: [PI / 2, 0, 0], n: 40, s: [1.05, 1, 0.9] }); for (const s of [-1, 1]) { k.cyl(dk, 0.18, 0.24, 2.5, s * 1.4, 1.15, -17.7, { c: '#c9cfdd' }); k.ball(glow('#ff4a3a', 3), 0.09, s * 1.4, 2.5, -17.7); }
    ballReturn(k, v, { c1: '#c9cfdd', c2: '#ff8a2a', balls: ['#38b04a', '#b9a6ff', '#ff8a2a'] });
    v.screens(k, [[-2.6, 2.3, -0.4]]);
    audience(v, [[-2.6, 0, 4.9, 2.6], [2.7, 0, 5.0, -2.7]]);
  },
};

export const VENUES = { classic, ship, ice, moon, ...VENUES2 };
