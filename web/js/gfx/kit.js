// A box of building blocks. Shapes are collected per material and merged,
// so a whole venue is a few dozen draw calls.

import * as T from '../../vendor/three.js';

const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color();
const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };

export class Kit {
  constructor() { this.bins = new Map(); this.stack = [new T.Matrix4()]; }

  /** Runs fn with everything placed relative to x, y, z and turned by ry. */
  at(x, y, z, ry, fn, s = 1) {
    const m = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, ry || 0, 0)), new T.Vector3(s, s, s));
    this.stack.push(this.stack.at(-1).clone().multiply(m));
    fn(this);
    this.stack.pop();
    return this;
  }

  /** o: { c: colour, r: [x, y, z] rotation, s: scale or [x, y, z], shadow } */
  add(mat, geo, x = 0, y = 0, z = 0, o = {}) {
    const key = mat.uuid + (o.shadow === false ? '-' : '');
    let bin = this.bins.get(key);
    if (!bin) this.bins.set(key, (bin = { mat, shadow: o.shadow !== false, list: [] }));
    const s = o.s ?? 1;
    M.compose(P.set(x, y, z), Q.setFromEuler(E.set(...(o.r || [0, 0, 0]))), Array.isArray(s) ? S.set(...s) : S.set(s, s, s));
    bin.list.push([geo, new T.Matrix4().multiplyMatrices(this.stack.at(-1), M), o.c === undefined ? 0xffffff : o.c]);
    return this;
  }

  box(mat, w, h, d, x, y, z, o = {}) {
    const b = o.b ?? Math.min(0.012, w / 5, h / 5, d / 5); // rounded edges catch the light
    if (b < 0.003 || o.flat) return this.add(mat, memo('box', () => new T.BoxGeometry(1, 1, 1)), x, y, z, { ...o, s: [w, h, d] });
    return this.add(mat, memo(`rb${w},${h},${d},${b}`, () => new T.RoundedBoxGeometry(w, h, d, 2, b)), x, y, z, o);
  }
  cyl(mat, r1, r2, h, x, y, z, o = {}) { return this.add(mat, memo(`c${r1},${r2},${h},${o.n || 20}`, () => new T.CylinderGeometry(r1, r2, h, o.n || 20)), x, y, z, o); }
  ball(mat, r, x, y, z, o = {}) { return this.add(mat, memo(`s${o.n || 20}`, () => new T.SphereGeometry(1, o.n || 20, Math.round((o.n || 20) * 0.7))), x, y, z, { ...o, s: Array.isArray(o.s) ? o.s.map((v) => v * r) : r * (o.s ?? 1) }); }
  cone(mat, r, h, x, y, z, o = {}) { return this.add(mat, memo(`k${r},${h},${o.n || 16}`, () => new T.ConeGeometry(r, h, o.n || 16)), x, y, z, o); }
  torus(mat, r, t, x, y, z, o = {}) { return this.add(mat, memo(`t${r},${t},${o.arc || 7}`, () => new T.TorusGeometry(r, t, 10, o.n || 32, o.arc || Math.PI * 2)), x, y, z, o); }
  lathe(mat, pts, x, y, z, o = {}) { return this.add(mat, new T.LatheGeometry(pts.map(([a, b]) => new T.Vector2(a, b)), o.n || 28), x, y, z, o); }
  /** A tube through points; r may be a function of 0..1. */
  tube(mat, pts, r, o = {}) {
    const c = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)), !!o.closed);
    const n = o.n || Math.max(8, pts.length * 5), k = o.k || 8;
    const g = new T.TubeGeometry(c, n, 1, k, !!o.closed), a = g.attributes.position;
    for (let i = 0; i <= n; i++) { const q = c.getPointAt(i / n), w = typeof r === 'function' ? r(i / n) : r; for (let j = 0; j <= k; j++) { const m = i * (k + 1) + j; a.setXYZ(m, q.x + (a.getX(m) - q.x) * w, q.y + (a.getY(m) - q.y) * w, q.z + (a.getZ(m) - q.z) * w); } }
    if (typeof r === 'function') g.computeVertexNormals();
    return this.add(mat, g, 0, 0, 0, o);
  }
  /** A flat outline [[x, y], ...] with thickness d. */
  slab(mat, pts, d, x, y, z, o = {}) {
    const s = new T.Shape(pts.map(([a, b]) => new T.Vector2(a, b)));
    const g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: o.bevel !== 0, bevelSize: o.bevel ?? 0.008, bevelThickness: o.bevel ?? 0.008, bevelSegments: 2, curveSegments: 12 });
    return this.add(mat, g, x, y, z, o);
  }
  plane(mat, w, h, x, y, z, o = {}) { return this.add(mat, memo(`p${w},${h},${o.n || 1}`, () => new T.PlaneGeometry(w, h, o.n || 1, o.n || 1)), x, y, z, o); }

  /** Merges everything into meshes under parent. */
  build(parent) {
    for (const { mat, shadow, list } of this.bins.values()) {
      let nv = 0, ni = 0;
      for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let v = 0, i = 0;
      const N = new T.Matrix3();
      for (const [g, m, c] of list) {
        const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, count = p.count, flip = m.determinant() < 0;
        N.getNormalMatrix(m); C.set(c);
        for (let k = 0; k < count; k++) {
          P.fromBufferAttribute(p, k).applyMatrix4(m).toArray(pos, (v + k) * 3);
          P.fromBufferAttribute(n, k).applyMatrix3(N).normalize().toArray(nor, (v + k) * 3);
          if (t) { uv[(v + k) * 2] = t.getX(k); uv[(v + k) * 2 + 1] = t.getY(k); }
          C.toArray(col, (v + k) * 3);
        }
        const q = g.index;
        const ic = q ? q.count : count;
        for (let k = 0; k < ic; k += 3) {
          const a = q ? q.getX(k) : k, b = q ? q.getX(k + 1) : k + 1, d = q ? q.getX(k + 2) : k + 2;
          idx[i++] = v + a; idx[i++] = v + (flip ? d : b); idx[i++] = v + (flip ? b : d);
        }
        v += count;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      g.setIndex(new T.BufferAttribute(idx, 1));
      const mesh = new T.Mesh(g, mat);
      mesh.castShadow = shadow && !mat.isMeshBasicMaterial && !mat.transparent;
      mesh.receiveShadow = !mat.isMeshBasicMaterial;
      parent.add(mesh);
    }
    this.bins.clear();
    return parent;
  }
}

/** A canvas texture. draw(ctx, w, h) */
export function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  if (o.repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...o.repeat); }
  return t;
}
