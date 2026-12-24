// Signed distance fields, a sparse surface-nets mesher and skin weights:
// the clay and the kiln of the character baker.
import { MeshoptSimplifier } from 'meshoptimizer';

const { sqrt, abs, max, min, hypot, exp, sin, cos, PI } = Math;
export const D2R = PI / 180;

// --- primitives: functions (x, y, z) => distance ---------------------------
const rotor = (rx = 0, ry = 0, rz = 0) => { // inverse rotation (XYZ order), or null
  if (!rx && !ry && !rz) return null;
  const [a, b, c] = [rx * D2R, ry * D2R, rz * D2R];
  const [ca, sa, cb, sb, cc, sc] = [cos(a), sin(a), cos(b), sin(b), cos(c), sin(c)];
  // R = Rz * Ry * Rx, transposed below
  return [cc * cb, sc * cb, -sb, cc * sb * sa - sc * ca, sc * sb * sa + cc * ca, cb * sa, cc * sb * ca + sc * sa, sc * sb * ca - cc * sa, cb * ca];
};
const local = (c, rot, fn) => {
  const m = rotor(...(rot || []));
  const [cx, cy, cz] = c;
  if (!m) return (x, y, z) => fn(x - cx, y - cy, z - cz);
  return (x, y, z) => { x -= cx; y -= cy; z -= cz; return fn(m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z); };
};
export const ell = (c, r, rot) => {
  const [a, b, d] = Array.isArray(r) ? r : [r, r, r];
  const a2 = a * a, b2 = b * b, d2 = d * d;
  return local(c, rot, (x, y, z) => {
    const k0 = sqrt((x * x) / a2 + (y * y) / b2 + (z * z) / d2);
    const k1 = sqrt((x * x) / (a2 * a2) + (y * y) / (b2 * b2) + (z * z) / (d2 * d2));
    return k1 < 1e-9 ? -min(a, b, d) : (k0 * (k0 - 1)) / k1;
  });
};
/** Capsule with two radii. */
export const cone = (a, b, ra, rb = ra) => {
  const [ax, ay, az] = a, bx = b[0] - ax, by = b[1] - ay, bz = b[2] - az, L = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    x -= ax; y -= ay; z -= az;
    const t = max(0, min(1, (x * bx + y * by + z * bz) / L));
    return hypot(x - bx * t, y - by * t, z - bz * t) - (ra + (rb - ra) * t);
  };
};
/** A tube through points [x, y, z, r]. */
export const tube = (pts) => {
  const segs = pts.slice(1).map((p, i) => cone(pts[i], p, pts[i][3], p[3]));
  return (x, y, z) => { let d = 1e9; for (const s of segs) d = min(d, s(x, y, z)); return d; };
};
export const box = (c, half, r = 0.01, rot) => {
  const [a, b, d] = half.map((v) => v - r);
  return local(c, rot, (x, y, z) => {
    const qx = abs(x) - a, qy = abs(y) - b, qz = abs(z) - d;
    return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
  });
};
/** Ring around the local y axis; sy squashes its thickness, sx/sz its shape. */
export const torus = (c, R, r, rot, sx = 1, sz = 1, sy = 1) => local(c, rot, (x, y, z) => hypot(hypot(x / sx, z / sz) - R, y / sy) * min(sx, sz, 1) - r);
export const cyl = (c, r, h, round = 0.005, rot) => local(c, rot, (x, y, z) => {
  const a = hypot(x, z) - r + round, b = abs(y) - h + round;
  return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - round;
});
/** Frustum along y from radius r0 (bottom) to r1 (top), half height h. */
export const frustum = (c, r0, r1, h, rot) => local(c, rot, (x, y, z) => {
  const t = max(0, min(1, (y + h) / (2 * h)));
  const s = (r0 - r1) / (2 * h);
  return max((hypot(x, z) - (r0 + (r1 - r0) * t)) / sqrt(1 + s * s), abs(y) - h);
});
export const plane = (n, d) => { const l = hypot(...n); return (x, y, z) => (x * n[0] + y * n[1] + z * n[2]) / l - d; };

export const smin = (a, b, k) => { if (k <= 0) return min(a, b); const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * h * k * (1 / 6); };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const smooth = (a, b, x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mirror = (f) => (x, y, z) => f(-x, y, z);

export const hex = (s) => { const n = parseInt(s.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

// cheap value noise for painting and wrinkles
const h3 = (x, y, z) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export const noise = (x, y, z) => {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t), u = s(x - X), v = s(y - Y), w = s(z - Z);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h3(X, Y, Z), h3(X + 1, Y, Z), u), l(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v),
    l(l(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), l(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v), w);
};

/**
 * A part is one mesh with one material:
 *   { kind, prims: [{ f, bone, k, color, aux, w }], cut: [{ f, k, color, aux }],
 *     paint: [{ f, color, aux, soft }], warp, cell, error, bone }
 * prims are blended into each other, cuts are carved out, paint colours the
 * surface inside f < 0 with a soft edge. aux is fur length for fur (0..1)
 * and the signed distance to the trim for cloth.
 */
export function bake(part, bones) {
  const { prims, cut = [], paint = [], cell = 0.012 } = part;
  const field = (x, y, z) => {
    let d = 1e3;
    for (const p of prims) d = smin(d, p.f(x, y, z), p.k ?? 0.03);
    for (const c of cut) d = smax(d, -c.f(x, y, z), c.k ?? 0.01);
    return part.warp ? d + part.warp(x, y, z) : d;
  };
  // bounds
  const lo = part.lo || [-1.3, -0.05, -1.1], hi = part.hi || [1.3, 2.6, 1.1];
  const B = 8, bs = B * cell, reach = bs * 0.87 + cell * 2;
  const nb = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / bs));
  const N = [nb[0] * B + 1, nb[1] * B + 1, nb[2] * B + 1];
  const cache = new Map();
  const at = (i, j, k) => {
    const key = i + N[0] * (j + N[1] * k);
    let v = cache.get(key);
    if (v === undefined) { v = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell); cache.set(key, v); }
    return v;
  };
  const verts = [], idx = [], cells = new Map();
  const ckey = (i, j, k) => i + N[0] * (j + N[1] * k);
  const active = [];
  for (let bk = 0; bk < nb[2]; bk++) for (let bj = 0; bj < nb[1]; bj++) for (let bi = 0; bi < nb[0]; bi++) {
    const d = field(lo[0] + (bi + 0.5) * bs, lo[1] + (bj + 0.5) * bs, lo[2] + (bk + 0.5) * bs);
    if (abs(d) > reach * 1.5) continue;
    for (let k = bk * B; k < bk * B + B; k++) for (let j = bj * B; j < bj * B + B; j++) for (let i = bi * B; i < bi * B + B; i++) {
      let mask = 0, c = 0;
      const v = [];
      for (let n = 0; n < 8; n++) { v[n] = at(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2)); if (v[n] < 0) { mask |= 1 << n; c++; } }
      if (c === 0 || c === 8) continue;
      // average of the edge crossings
      let x = 0, y = 0, z = 0, m = 0;
      for (let n = 0; n < 8; n++) for (const ax of [1, 2, 4]) {
        if (n & ax) continue;
        const a = v[n], b = v[n | ax];
        if (a < 0 === b < 0) continue;
        const t = a / (a - b);
        x += (n & 1) + (ax === 1 ? t : 0); y += ((n >> 1) & 1) + (ax === 2 ? t : 0); z += (n >> 2) + (ax === 4 ? t : 0); m++;
      }
      cells.set(ckey(i, j, k), verts.length / 3);
      verts.push(lo[0] + (i + x / m) * cell, lo[1] + (j + y / m) * cell, lo[2] + (k + z / m) * cell);
      active.push([i, j, k, mask]);
    }
  }
  for (const [i, j, k, mask] of active) {
    const s0 = mask & 1;
    // edges from corner 0 along x, y and z; quads of the four cells around
    for (const [bit, da, db] of [[2, [0, 1, 0], [0, 0, 1]], [4, [0, 0, 1], [1, 0, 0]], [16, [1, 0, 0], [0, 1, 0]]]) {
      if (!!(mask & bit) === !!s0) continue;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => cells.get(ckey(i - a * da[0] - b * db[0], j - a * da[1] - b * db[1], k - a * da[2] - b * db[2])));
      if (q.some((v) => v === undefined)) continue;
      if (s0) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  // project on the surface, normals from the gradient
  const e = cell * 0.35, nv = verts.length / 3;
  const nor = new Float32Array(nv * 3);
  const grad = (x, y, z) => {
    const g = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)];
    const l = hypot(...g) || 1;
    return [g[0] / l, g[1] / l, g[2] / l, l / (2 * e)];
  };
  for (let v = 0; v < nv; v++) {
    let [x, y, z] = verts.slice(v * 3, v * 3 + 3), g;
    for (let it = 0; it < 2; it++) {
      g = grad(x, y, z);
      const d = max(-cell * 0.5, min(cell * 0.5, field(x, y, z) / max(0.5, g[3])));
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    g = grad(x, y, z);
    verts[v * 3] = x; verts[v * 3 + 1] = y; verts[v * 3 + 2] = z;
    nor.set(g.slice(0, 3), v * 3);
  }

  // simplify, keeping vertices where they are
  const pos = new Float32Array(verts);
  const col = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) col.set(shade(part, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]), v * 4);
  const attr = new Float32Array(nv * 7);
  for (let v = 0; v < nv; v++) { attr.set(nor.subarray(v * 3, v * 3 + 3), v * 7); attr.set(col.subarray(v * 4, v * 4 + 4), v * 7 + 3); }
  let [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(idx), pos, 3, attr, 7, [0.35, 0.35, 0.35, 0.5, 0.5, 0.5, part.kind === 'cloth' ? 0.1 : 0.3], null, Math.floor((idx.length * (part.keep ?? 0.42)) / 3) * 3, part.error ?? 0.004);
  const map = new Map(), use = [];
  const index = Array.from(out, (i) => { let n = map.get(i); if (n === undefined) { n = use.length; map.set(i, n); use.push(i); } return n; });

  // weights
  const names = bones.map((b) => b.n);
  const sk = part.soft ?? 0.03;
  const joints = [], weights = [];
  const P = [], C = [], NN = [];
  for (const v of use) {
    const [x, y, z] = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    P.push(x, y, z); NN.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); C.push(col[v * 4], col[v * 4 + 1], col[v * 4 + 2], col[v * 4 + 3]);
    const w = {};
    if (part.bone) w[part.bone] = 1;
    else {
      const ds = prims.map((p) => p.f(x, y, z));
      const m = min(...ds);
      prims.forEach((p, i) => {
        const f = exp(-(ds[i] - m) / sk);
        for (const [b, s] of typeof p.bone === 'function' ? Object.entries(p.bone(x, y, z)) : [[p.bone, 1]]) w[b] = max(w[b] || 0, f * s);
      });
    }
    const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, t) => s + t[1], 0);
    let rest = 255;
    const js = [0, 0, 0, 0], ws = [0, 0, 0, 0];
    top.forEach(([b, f], i) => { const n = names.indexOf(b); if (n < 0) throw new Error('no bone ' + b); js[i] = n; ws[i] = Math.round((f / sum) * 255); rest -= ws[i]; });
    ws[0] += rest;
    joints.push(...js); weights.push(...ws);
  }
  return { kind: part.kind, opt: part.opt || {}, pos: P, nor: NN, col: C, joints, weights, index };
}

function shade(part, x, y, z) {
  const ds = part.prims.map((p) => p.f(x, y, z)), m = min(...ds);
  let r = 0, g = 0, b = 0, a = 0, W = 0;
  part.prims.forEach((p, i) => {
    const w = exp(-(ds[i] - m) / (p.blend ?? part.blend ?? 0.008));
    const c = typeof p.color === 'function' ? p.color(x, y, z) : p.color;
    r += c[0] * w; g += c[1] * w; b += c[2] * w; a += (typeof p.aux === 'function' ? p.aux(x, y, z) : p.aux ?? 0) * w; W += w;
  });
  let out = [r / W, g / W, b / W, a / W];
  const mix = (c, aux, t) => { if (c) for (let i = 0; i < 3; i++) out[i] += (c[i] - out[i]) * t; if (aux !== undefined) out[3] += (aux - out[3]) * t; };
  for (const p of part.paint || []) { const s = p.soft ?? 0.012; mix(p.color, p.aux, smooth(s, -s, p.f(x, y, z)) * (p.mix ?? 1)); }
  for (const c of part.cut || []) if (c.color) mix(c.color, c.aux ?? 0, smooth(0.006, -0.002, c.f(x, y, z) - 0.004));
  if (part.auxFn) out[3] = max(0, min(1, 0.5 + part.auxFn(x, y, z) * 8));
  return out;
}
export const ready = MeshoptSimplifier.ready;
