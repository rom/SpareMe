// The shared body: skeleton, arms, legs, bowling shirt, trousers and shoes.
import { ell, cone, tube, box, torus, cyl, plane, hex, smooth, noise, smax, smin } from './sdf.mjs';

const { sin, cos, min, max, hypot, abs } = Math;
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export class Sculpt {
  constructor(o) {
    // proportions in metres; see cast.mjs for what each animal changes
    this.o = o = { legs: 0.44, hipX: 0.1, legR: 0.07, ankleR: 0.045, waist: [0.17, 0.14, 0.14], belly: [0.18, 0.16, 0.16], bellyZ: 0.02, chest: [0.17, 0.15, 0.14],
      torso: 0.46, shX: 0.17, upper: 0.2, fore: 0.2, armR: 0.05, wristR: 0.038, hand: 1, neckR: 0.075, neck: 0.1, head: 1, headZ: 0.02, sleeve: 0.62, shoe: 1, legwear: 'trousers', wing: false, ...o };
    const hipY = o.legs, chestY = hipY + o.torso * 0.72, neckY = hipY + o.torso;
    const a = 0.72, dir = [sin(a), -cos(a), 0.04];
    const sh = [o.shX, neckY - 0.075, 0];
    const el = sh.map((v, i) => v + dir[i] * o.upper), wr = el.map((v, i) => v + dir[i] * o.fore);
    const H = (this.H = o.headAt || [0, neckY + o.neck + 0.17 * o.head, o.headZ]);
    this.hs = o.head;
    Object.assign(this, { hipY, chestY, neckY, sh, el, wr, dir });
    const m = (p) => [-p[0], p[1], p[2]];
    const knuckle = wr.map((v, i) => v + dir[i] * 0.075 * o.hand);
    const J = o.jaw || [0, -0.07, 0.06];
    const ear = o.ear || [0.15, 0.14, 0];
    const hw = (p) => p.map((v, i) => H[i] + v * o.head);
    const tail = o.tailAt || [[0, hipY + 0.05, -0.12], [0, hipY + 0.05, -0.27], [0, hipY + 0.05, -0.42]];
    this.bones = [
      ['root', null, [0, 0, 0]], ['hips', 'root', [0, hipY + 0.03, 0]], ['spine', 'hips', [0, hipY + o.torso * 0.35, 0]], ['chest', 'spine', [0, chestY - 0.04, 0]],
      ['neck', 'chest', [0, neckY - 0.01, 0]], ['head', 'neck', [0, H[1] - 0.13 * o.head, H[2] - 0.02]], ['jaw', 'head', hw(J)], ['earL', 'head', hw(ear)], ['earR', 'head', m(hw(ear))],
      ['uarmL', 'chest', sh], ['farmL', 'uarmL', el], ['handL', 'farmL', wr], ['fingL', 'handL', knuckle],
      ['uarmR', 'chest', m(sh)], ['farmR', 'uarmR', m(el)], ['handR', 'farmR', m(wr)], ['fingR', 'handR', m(knuckle)],
      ['thighL', 'hips', [o.hipX, hipY, 0]], ['shinL', 'thighL', [o.hipX, hipY * 0.52, 0.008]], ['footL', 'shinL', [o.hipX, 0.075, 0]],
      ['thighR', 'hips', [-o.hipX, hipY, 0]], ['shinR', 'thighR', [-o.hipX, hipY * 0.52, 0.008]], ['footR', 'shinR', [-o.hipX, 0.075, 0]],
      ['tail1', 'hips', tail[0]], ['tail2', 'tail1', tail[1]], ['tail3', 'tail2', tail[2]],
    ].map(([n, p, pos]) => ({ n, p, pos }));
    this.fur = { kind: 'fur', prims: [], cut: [], paint: [], cell: 0.0115, blend: 0.012 };
    this.jaw = { kind: 'fur', prims: [], cut: [], paint: [], cell: 0.0095, bone: 'jaw' };
    this.extra = [];
    this.eyes = [];
    this.limbs();
  }

  // --- helpers in head space (unit: the head is about 0.4 wide) -------------
  hp(p) { return p.map((v, i) => this.H[i] + v * this.hs); }
  hr(r) { return Array.isArray(r) ? r.map((v) => v * this.hs) : r * this.hs; }
  prim(part, f, bone, color, o = {}) { part.prims.push({ f, bone, color: typeof color === 'string' ? hex(color) : color, k: 0.05, aux: 0.35, ...o }); return this; }
  /** Ellipsoid on the head; sym adds its mirror image. */
  E(c, r, color, o = {}) {
    const part = o.part || this.fur, bone = o.bone || 'head';
    this.prim(part, ell(this.hp(c), this.hr(r), o.rot), bone, color, o);
    if (o.sym) this.prim(part, ell(this.hp([-c[0], c[1], c[2]]), this.hr(r), o.rot && [o.rot[0], -o.rot[1], -o.rot[2]]), bone.replace(/L$/, 'R'), color, o);
    return this;
  }
  /** Tube on the head through [x, y, z, r] points. */
  T(pts, color, o = {}) {
    const part = o.part || this.fur, bone = o.bone || 'head';
    const w = (s) => pts.map((p) => [...this.hp([p[0] * s, p[1], p[2]]), p[3] * this.hs]);
    this.prim(part, tube(w(1)), bone, color, o);
    if (o.sym) this.prim(part, tube(w(-1)), bone.replace(/L$/, 'R'), color, o);
    return this;
  }
  /** Paint an ellipsoidal area of the head. */
  P(c, r, color, o = {}) {
    const part = o.part || this.fur;
    const add = (f) => part.paint.push({ f, color: color && hex(color), soft: 0.012, ...o });
    add(ell(this.hp(c), this.hr(r), o.rot));
    if (o.sym) add(ell(this.hp([-c[0], c[1], c[2]]), this.hr(r), o.rot && [o.rot[0], -o.rot[1], -o.rot[2]]));
    return this;
  }
  /** Carve an ellipsoid out of the head. */
  X(c, r, color, o = {}) {
    const part = o.part || this.fur;
    const add = (cc, rot) => part.cut.push({ f: ell(this.hp(cc), this.hr(r), rot), color: color && hex(color), k: 0.012, ...o });
    add(c, o.rot);
    if (o.sym) add([-c[0], c[1], c[2]], o.rot && [o.rot[0], -o.rot[1], -o.rot[2]]);
    return this;
  }
  /** A carved line through points of the head (the smile). */
  line(pts, r, color, o = {}) {
    for (const s of o.sym === false ? [1] : [1, -1]) {
      this.fur.cut.push({ f: tube(pts.map((p) => [...this.hp([p[0] * s, p[1], p[2]]), r * this.hs])), color: hex(color), k: 0.008 });
    }
    return this;
  }
  /** Mouth: cavity in the muzzle, lower jaw, tongue; teeth optional. */
  mouth(c, r, color, o = {}) {
    this.X(c, r, '#5a1420', { k: 0.014 });
    const [x, y, z] = c, [a, b, d] = r;
    this.E(o.chin || [x, y - b * 0.08, z - d * 0.06], o.chinR || [a * 0.92, b * 0.8, d * 0.95], color, { part: this.jaw, aux: o.aux ?? 0.12, k: 0.02 });
    this.jaw.cut.push({ f: ell(this.hp([x, y + b * 0.35, z + 0.0]), this.hr([a * 0.78, b * 0.85, d * 0.8])), color: hex('#7a1c2a'), k: 0.012 });
    this.extra.push({ kind: 'wet', bone: 'jaw', cell: 0.008, prims: [{ f: ell(this.hp([x, y - b * 0.32, z + d * 0.12]), this.hr([a * 0.55, b * 0.32, d * 0.66])), color: hex('#e8697a'), k: 0 }] });
    return this;
  }
  tooth(c, r, bone = 'head', color = '#fffbe8', rot) {
    const g = this.teeth ||= {};
    const p = (g[bone] ||= { kind: 'hard', bone, cell: 0.006, keep: 0.6, prims: [], opt: { gloss: 0.8 } });
    this.E(c, r, color, { part: p, k: 0.002, rot });
    return this;
  }
  eye(c, r, iris, o = {}) {
    this.eyes.push({ c: this.hp(c), r: r * this.hs, iris, lid: o.lid, pupil: o.pupil || 'round', white: o.white || '#ffffff', size: o.size || 0.62, brow: o.brow, browAt: o.browAt || 1.35, lashes: !!o.lashes, yaw: o.yaw ?? 0.12, sclera: o.sclera });
    if (o.noSocket) return this;
    for (const s of [1, -1]) {
      this.fur.paint.push({ f: ell(this.hp([c[0] * s, c[1], c[2]]), r * 1.25 * this.hs), aux: 0.02, soft: 0.02 });
      this.fur.cut.push({ f: ell(this.hp([c[0] * s, c[1], c[2]]), r * 1.0 * this.hs), k: 0.01, color: null });
    }
    return this;
  }
  /** A separate accessory mesh. */
  add(kind, bone, prims, o = {}) {
    this.extra.push({ kind, bone, cell: 0.009, ...o, prims: prims.map(([f, color, p]) => ({ f, color: typeof color === 'string' ? hex(color) : color, k: 0.004, aux: 0, ...p })) });
    return this;
  }

  // --- body ------------------------------------------------------------------
  limbs() {
    const { o, sh, el, wr, dir } = this;
    const c = o.colors;
    const m = (p) => [-p[0], p[1], p[2], ...p.slice(3)];
    const at = (p, u, side, z = 0) => [p[0] + dir[0] * u + side * -dir[1], p[1] + dir[1] * u + side * dir[0], p[2] + z];
    for (const [s, S] of [[(p) => p, 'L'], [m, 'R']]) {
      const add = (f, b, color, k, aux = 0.35) => this.prim(this.fur, f, b + S, color, { k, aux });
      add(cone(s(sh), s(el), o.armR, o.armR * 0.92), 'uarm', c.main, 0.03);
      const h = o.hand;
      if (o.wing) {
        // a flipper with three feather fingers
        add(cone(s(el), s(wr), o.armR * 0.95, o.wristR * 1.15), 'farm', c.main, 0.03);
        const palm = at(wr, 0.045 * h, 0);
        add(ell(s(palm), [0.034 * h, 0.062 * h, 0.052 * h], S === 'L' ? [0, 0, 41] : [0, 0, -41]), 'hand', c.hand || c.main, 0.035, 0.1);
        for (const [z, l, b] of [[0.034, 0.085, 1], [0.0, 0.1, 1], [-0.034, 0.08, 1]]) add(cone(s(at(wr, 0.07 * h, 0, z * h)), s(at(wr, (0.07 + l) * h, 0.004, z * 1.5 * h)), 0.025 * h, 0.013 * h), 'fing', c.hand2 || c.hand || c.main, 0.016, 0.08);
        add(cone(s(at(wr, 0.03 * h, -0.01, 0.04 * h)), s(at(wr, 0.075 * h, -0.025, 0.082 * h)), 0.02 * h, 0.014 * h), 'hand', c.hand2 || c.hand || c.main, 0.016, 0.08);
      } else {
        add(cone(s(el), s(wr), o.armR * 0.95, o.wristR), 'farm', c.fore || c.main, 0.03);
        const palm = at(wr, 0.045 * h, 0);
        add(ell(s(palm), [0.033 * h, 0.058 * h, 0.05 * h], S === 'L' ? [0, 0, 41] : [0, 0, -41]), 'hand', c.hand || c.main, 0.03, 0.08);
        for (const [z, l] of [[0.032, 0.062], [0, 0.072], [-0.032, 0.06]]) {
          const a = at(wr, 0.085 * h, 0, z * h), b = at(wr, (0.085 + l * 0.55) * h, -0.004, z * 1.15 * h), d = at(wr, (0.085 + l) * h, -0.018, z * 1.2 * h);
          add(tube([[...s(a), 0.0215 * h], [...s(b), 0.0205 * h], [...s(d), 0.018 * h]].map((q) => q)), 'fing', c.hand2 || c.hand || c.main, 0.01, 0.03);
        }
        add(tube([[...s(at(wr, 0.02 * h, -0.012, 0.03 * h)), 0.021 * h], [...s(at(wr, 0.055 * h, -0.022, 0.07 * h)), 0.0205 * h], [...s(at(wr, 0.09 * h, -0.03, 0.082 * h)), 0.017 * h]]), 'hand', c.hand2 || c.hand || c.main, 0.012, 0.03);
      }
      if (o.legwear !== 'trousers') { // bare shins
        const x = S === 'L' ? o.hipX : -o.hipX, k = o.legs * 0.52;
        add(cone([x, o.legs, 0], [x, k, 0.008], o.legR, o.legR * 0.86), 'thigh', c.legs || c.main, 0.02, o.legFur ?? 0.3);
        add(cone([x, k, 0.008], [x, 0.09, 0], o.legR * 0.84, o.ankleR), 'shin', c.legs || c.main, 0.02, o.legFur ?? 0.3);
        if (o.knee) add(ell([x, k, 0.01], o.knee), 'shin', c.legs || c.main, 0.02, 0);
      }
    }
    const { neckY, chestY } = this;
    // the chest shows in the open collar
    this.prim(this.fur, ell([0, chestY, 0], o.chest.map((v) => v - 0.006)), 'chest', c.chest || c.neck || c.main, { k: 0.06, aux: (x, y, z) => (z > 0.02 && y > neckY - 0.15 && abs(x) < 0.06 ? 0.3 : 0) });
    this.prim(this.fur, cone([0, neckY - 0.06, 0], [0, neckY + o.neck * 0.8, o.headZ * 0.5], o.neckR * 1.05, o.neckR), 'neck', c.neck || c.main, { k: 0.05 });
  }

  shirt(style) {
    const { o, sh, el, dir, hipY, neckY, chestY } = this;
    const m = (p) => [-p[0], p[1], p[2]];
    const g = 0.014; // ease of the cloth
    const inf = (r) => r.map((v) => v + g);
    const sleeveEnd = sh.map((v, i) => v + dir[i] * (o.upper + o.fore) * (style.long ? 0.93 : o.sleeve * 0.62));
    const hem = style.hem ?? hipY - 0.015;
    const prims = [
      { f: ell([0, chestY, 0], inf(o.chest)), bone: 'chest', k: 0.1 },
      { f: ell([0, hipY + o.torso * 0.36, o.bellyZ], inf(o.belly)), bone: 'spine', k: 0.12 },
      { f: ell([0, hipY + 0.045, 0], inf(o.waist)), bone: 'hips', k: 0.12 },
      { f: cone([0, neckY - 0.1, -0.005], [0, neckY - 0.03, 0], o.neckR + 0.055, o.neckR + 0.03), bone: 'chest', k: 0.09 },
    ];
    const sleeves = [];
    for (const [f, S] of [[(p) => p, 'L'], [m, 'R']]) {
      const a = f(sh), b = f(sleeveEnd), r = o.armR + (style.long ? 0.014 : 0.024);
      if (style.long) {
        const e = f(el), r2 = o.wristR + 0.018;
        prims.push({ f: cone(a, e, r + 0.012, r), bone: 'uarm' + S, k: 0.05 }, { f: cone(e, b, r, r2), bone: 'farm' + S, k: 0.03 });
      } else prims.push({ f: cone(a, b, r + 0.008, r + 0.004), bone: (x) => { const t = smooth(o.shX * 0.55, o.shX * 1.05, abs(x)); return { ['uarm' + S]: t, chest: 1 - t }; }, k: 0.06 });
      const n = S === 'L' ? dir : [-dir[0], dir[1], dir[2]];
      const off = b[0] * n[0] + b[1] * n[1] + b[2] * n[2];
      sleeves.push({ end: plane(n, off), fat: cone(b, b.map((v, i) => v + n[i] * 0.3), o.armR + 0.055), core: cone(a, b.map((v, i) => v + n[i] * 0.1), (style.long ? o.wristR + 0.006 : o.armR + 0.012)), S });
    }
    for (const p of prims) p.color = [1, 1, 1];
    const cut = [
      { f: plane([0, 1, 0], hem), k: 0.004 }, // below the hem
      { f: (x, y, z) => max(ell([0, hipY + 0.03, 0], [o.waist[0] + 0.001, o.waist[1] + 0.02, o.waist[2] + 0.001])(x, y, z), y - hem - 0.035), k: 0.004 },
      { f: cone([0, neckY - 0.045, 0.02], [0, neckY + 0.14, 0.03], o.neckR + 0.004, o.neckR + 0.075), k: 0.012 },
      { f: (x, y, z) => (z > 0 ? max(abs(x) * 0.82 - (y - (neckY - (style.vee ?? 0.13))) * 0.42, -(z - 0.03)) : 1), k: 0.012 }, // open collar
    ];
    for (const s of sleeves) {
      cut.push({ f: (x, y, z) => max(-s.end(x, y, z), s.fat(x, y, z)), k: 0.004 });
      cut.push({ f: (x, y, z) => max(s.core(x, y, z), -s.end(x, y, z) - 0.035), k: 0.004 });
    }
    // where the contrasting trim goes: hem, sleeve ends, collar, button strip
    const trims = (x, y, z) => {
      let d = y - hem - 0.022;
      for (const s of sleeves) if (s.fat(x, y, z) < 0.03) d = min(d, -s.end(x, y, z) - 0.024);
      if (z > 0 && !style.closed) d = min(d, abs(x) - 0.017);
      return d;
    };
    const wrinkle = (x, y, z) => {
      const side = abs(x) - o.belly[0] * 0.4;
      const waist = Math.exp(-(((y - hipY - 0.06) / 0.09) ** 2)), pit = Math.exp(-((hypot(abs(x) - o.shX * 0.95, y - neckY + 0.15) / 0.1) ** 2));
      return -0.0035 * waist * sin(y * 95 + noise(x * 9, y * 5, z * 9) * 7) * smooth(-0.05, 0.1, side) - 0.004 * pit * sin((y - abs(x)) * 90 + noise(x * 14, y * 8, z * 14) * 4) - 0.0025 * (noise(x * 13, y * 7, z * 13) - 0.5);
    };
    this.extra.push({ kind: 'cloth', prims, cut, warp: wrinkle, auxFn: trims, cell: 0.0125, soft: 0.05, keep: 0.4, error: 0.003, opt: { style: 'shirt', ...style, hem, neckY, chestY, hipY, chestZ: o.chest[2] + g, w: o.chest[0], shX: o.shX } });
    if (!style.closed) this.collar(prims, cut[2].f, style.vee ?? 0.13);
    this.badge = { y: chestY + 0.03, x: o.chest[0] * 0.5, z: o.chest[2] + g };
    return this;
  }

  /** Two collar points that lie on the shirt, and a stand around the neck. */
  collar(prims, hole, vee) {
    const { o, neckY } = this;
    const outer = (x, y, z) => { let d = 1e3; for (const p of prims) d = smin(d, p.f(x, y, z), p.k); return d; };
    const R = o.neckR + 0.03;
    const ring = torus([0, neckY - 0.01, -0.004], R, 0.0105, [16, 0, 0], 1, 1, 2.1);
    const flap = (x, y, z) => {
      const ax = abs(x), v = (ax * 0.82 - (y - (neckY - vee)) * 0.42) / 0.92; // distance from the opening
      const tip = (neckY - 0.112 - y) * 0.86 + (ax - 0.06) * 0.5; // slanted lower edge
      const side = (ax - R - 0.03) * 0.8 + (neckY - 0.075 - y) * 0.35;
      return smax(smax(outer(x, y, z) - 0.0085, max(-v - 0.002, tip, side, -z + 0.01), 0.004), -hole(x, y, z) - 0.006, 0.004);
    };
    this.extra.push({ kind: 'cloth', bone: 'chest', cell: 0.0075, keep: 0.5, prims: [{ f: (x, y, z) => smax(ring(x, y, z), z - R * 0.8, 0.01), color: [1, 1, 1], k: 0.01 }, { f: flap, color: [1, 1, 1], k: 0.008 }],
      auxFn: () => -0.05, opt: { style: 'trim' } });
  }

  trousers(color, o2 = {}) {
    const { o, hipY } = this, g = 0.012;
    const col = [1, 1, 1];
    const short = o.legwear === 'shorts', cutY = short ? hipY * 0.6 : 0.075;
    const prims = [{ f: ell([0, hipY + 0.045, 0], o.waist.map((v, i) => v + (i === 1 ? -0.01 : 0.004))), bone: 'hips', k: 0.06, color: col }];
    for (const [x, S] of [[o.hipX, 'L'], [-o.hipX, 'R']]) {
      const k = hipY * 0.52;
      prims.push({ f: cone([x * 0.95, hipY + 0.01, 0], [x, k, 0.008], o.legR + g + 0.014, o.legR * 0.88 + g + (short ? 0.014 : 0)), bone: (px, y) => { const t = smooth(hipY + 0.05, hipY - 0.07, y); return { ['thigh' + S]: t, hips: 1 - t }; }, k: 0.045, color: col });
      if (!short) prims.push({ f: cone([x, k, 0.008], [x, 0.09, -0.004], o.legR * 0.88 + g, o.ankleR + g + 0.014), bone: 'shin' + S, k: 0.025, color: col });
    }
    const warp = (x, y, z) => -0.004 * Math.exp(-(((y - 0.115) / 0.035) ** 2)) * sin(y * 210 + noise(x * 20, y * 4, z * 20) * 3) - 0.003 * Math.exp(-(((y - hipY * 0.52) / 0.05) ** 2)) * sin(y * 120 + z * 40) - 0.002 * (noise(x * 16, y * 8, z * 16) - 0.5);
    this.extra.push({ kind: 'cloth', prims, warp, cut: [{ f: plane([0, 1, 0], cutY), k: 0.004 }], auxFn: (x, y) => y - cutY - (short ? 0.02 : -0.2), cell: 0.0125, keep: 0.32, error: 0.004, opt: { style: 'legs', color, ...o2 } });
    return this;
  }

  skirt(color, o2 = {}) {
    const { o, hipY } = this, bottom = o2.bottom ?? hipY * 0.55, R = o2.r ?? 0.23;
    const f = (x, y, z) => {
      const t = max(0, min(1, (hipY + 0.1 - y) / (hipY + 0.1 - bottom)));
      const a = Math.atan2(z, x), r = o.waist[0] * 0.98 + (R - o.waist[0]) * t ** 0.8 + 0.012 * t * sin(a * 11);
      return max(max((hypot(x, z * 1.12) - r) * 0.8, bottom - y), y - hipY - 0.1);
    };
    this.extra.push({ kind: 'cloth', cell: 0.0125, prims: [{ f, color: [1, 1, 1], bone: (x, y) => { const t = smooth(hipY + 0.02, bottom, y) * 0.75; const l = smooth(-0.08, 0.08, x); return { hips: 1 - t, thighL: t * l, thighR: t * (1 - l) }; } }],
      cut: [{ f: (x, y, z) => max(f(x, y, z) + 0.012, y - hipY + 0.02), k: 0.003 }], auxFn: (x, y) => y - bottom - 0.022, opt: { style: 'legs', color, ...o2 } });
    return this;
  }

  shoes(c1, c2, sole = '#d8c7a0') {
    const { o } = this, q = o.shoe;
    for (const [x, S] of [[o.hipX, 'L'], [-o.hipX, 'R']]) {
      const s = S === 'L' ? 1 : -1, out = 0.01 * s;
      const W = 0.056 * q, L = 0.12 * q, zc = 0.045 * q;
      const a = hex(c1), b = hex(c2);
      this.extra.push({ kind: 'leather', bone: 'foot' + S, cell: 0.0085, keep: 0.45, opt: {}, blend: 0.003, prims: [
        { f: ell([x + out, 0.045 * q + 0.012, zc + 0.075 * q], [W * 1.12, 0.046 * q, 0.075 * q]), color: a, k: 0.05 },
        { f: ell([x, 0.05 * q + 0.012, zc - 0.05 * q], [W * 0.92, 0.056 * q, 0.07 * q]), color: b, k: 0.05 },
        { f: cone([x, 0.07 * q, -0.008], [x, 0.098, -0.006], o.ankleR + 0.018, o.ankleR + 0.022), color: b, k: 0.035 },
      ], cut: [{ f: plane([0, 1, 0], 0.018), k: 0.004 }, { f: cone([x, 0.095, -0.006], [x, 0.16, -0.006], o.ankleR + 0.011, o.ankleR + 0.014), k: 0.005, color: hex('#3a2a22') }],
      paint: [{ f: ell([x + out, 0.03 * q, zc + 0.112 * q], [W * 1.3, 0.08, 0.052 * q]), color: b, soft: 0.004 }] });
      this.extra.push({ kind: 'leather', bone: 'foot' + S, cell: 0.0085, keep: 0.4, prims: [{ f: (px, py, pz) => { const z = (pz - zc) / L, w = W * (1.05 + 0.16 * max(-1, min(1, z))) + 0.007; return max(smax(hypot((px - x - out * (0.4 + 0.6 * z)) / w, z * 0.98) * w - w, abs(py - 0.012) - 0.011, 0.012), z - 1.05); }, color: hex(sole), k: 0 }] });
      const laces = [];
      for (let i = 0; i < 4; i++) { const z = zc + (0.0 + i * 0.026) * q, y = (0.108 - i * 0.0085) * q; laces.push({ f: tube([[x - 0.024 * q, y - 0.007, z, 0.0048], [x, y + 0.002, z + 0.004, 0.0052], [x + 0.024 * q, y - 0.007, z, 0.0048]]), color: hex('#fffdf4'), k: 0.002 }); }
      laces.push({ f: torus([x + 0.02, 0.112 * q, zc - 0.004], 0.014, 0.004, [50, 0, 20]), color: hex('#fffdf4'), k: 0.002 }, { f: torus([x - 0.02, 0.112 * q, zc - 0.004], 0.014, 0.004, [50, 0, -20]), color: hex('#fffdf4'), k: 0.002 });
      this.extra.push({ kind: 'plain', bone: 'foot' + S, cell: 0.005, keep: 0.4, prims: laces });
    }
    return this;
  }

  tail(pts, color, o = {}) {
    const [a, b, c] = this.bones.slice(-3);
    pts.slice(1).forEach((p, i) => {
      const t = i / (pts.length - 1);
      this.prim(this.fur, cone(pts[i], p, pts[i][3], p[3]), t < 0.34 ? 'tail1' : t < 0.67 ? 'tail2' : 'tail3', typeof color === 'function' ? color(t, i) : color, { k: 0.02, aux: 0.7, blend: 0.006, ...o });
    });
    return this;
  }

  done(meta) {
    const parts = [this.fur];
    if (this.jaw.prims.length) parts.push(this.jaw);
    parts.push(...Object.values(this.teeth || {}), ...this.extra);
    return { meta: { ...meta, eyes: this.eyes, badge: this.badge, H: this.H, hs: this.hs, armLen: this.o.upper + this.o.fore, hand: this.o.hand, legs: this.o.legs, wing: this.o.wing }, bones: this.bones, parts };
  }
}
export { ell, cone, tube, box, torus, cyl, plane, hex, smooth, noise, mixc };
