// Loads the baked characters and gives them a skeleton, eyes and a voice in
// the matter. Poses and animations are in anim.js.

import * as T from '../../vendor/three.js';
import { skinMaterial, furMaterial, clothMaterial, plainMaterial, eyeMaterial } from './materials.js';
import { Rig } from './rig.js';

const cache = new Map();
export const FUR_LENGTH = 0.05;

/** Fetches a model once; returns { head, buf }. */
export function loadModel(name) {
  if (!cache.has(name)) {
    cache.set(name, fetch(new URL(`../../models/${name}.bin`, import.meta.url)).then(async (r) => {
      if (!r.ok) throw new Error(`model ${name}: ${r.status}`);
      const buf = await r.arrayBuffer();
      const n = new DataView(buf).getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
      head.geos = head.parts.map((p) => geometry(p, buf, 4 + n));
      return head;
    }).catch((e) => { cache.delete(name); throw e; }));
  }
  return cache.get(name);
}

const S2L = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

function geometry(p, buf, base) {
  const g = new T.BufferGeometry();
  const q = new Uint16Array(buf, base + p.at.pos, p.nv * 3);
  const pos = new Float32Array(p.nv * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = p.lo[i % 3] + (q[i] / 65535) * p.ext[i % 3];
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  const n = new Int8Array(buf, base + p.at.nor, p.nv * 3), n4 = new Int8Array(p.nv * 4);
  for (let i = 0; i < p.nv; i++) { n4[i * 4] = n[i * 3]; n4[i * 4 + 1] = n[i * 3 + 1]; n4[i * 4 + 2] = n[i * 3 + 2]; }
  const nb = new T.InterleavedBuffer(n4, 4);
  g.setAttribute('normal', new T.InterleavedBufferAttribute(nb, 3, 0, true));
  const c = new Uint8Array(buf, base + p.at.col, p.nv * 4), col = new Float32Array(p.nv * 3), aux = new Float32Array(p.nv);
  for (let i = 0; i < p.nv; i++) { for (let k = 0; k < 3; k++) col[i * 3 + k] = S2L[c[i * 4 + k]]; aux[i] = c[i * 4 + 3] / 255; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setAttribute('aux', new T.BufferAttribute(aux, 1));
  g.setAttribute('skinIndex', new T.BufferAttribute(new Uint8Array(buf, base + p.at.jnt, p.nv * 4), 4));
  g.setAttribute('skinWeight', new T.BufferAttribute(new Uint8Array(buf, base + p.at.wgt, p.nv * 4), 4, true));
  g.setIndex(new T.BufferAttribute(p.wide ? new Uint32Array(buf, base + p.at.idx, p.ni) : new Uint16Array(buf, base + p.at.idx, p.ni), 1));
  return g;
}

const half = new T.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const ball = new T.SphereGeometry(1, 32, 24);

export class Character extends T.Group {
  /** quality: { shells } — the number of fur layers, 0 = none */
  static async create(name, quality) { return new Character(await loadModel(name), quality); }

  constructor(model, { shells = 14 } = {}) {
    super();
    this.model = model;
    this.meta = model.meta;
    this.name = model.name;
    const idx = Object.fromEntries(model.bones.map((b, i) => [b.n, i]));
    this.bones = model.bones.map((b) => {
      const o = new T.Bone();
      o.name = b.n;
      const p = b.p ? model.bones[idx[b.p]].pos : [0, 0, 0];
      o.position.set(b.pos[0] - p[0], b.pos[1] - p[1], b.pos[2] - p[2]);
      o.userData.rest = o.position.clone();
      return o;
    });
    model.bones.forEach((b, i) => { if (b.p) this.bones[idx[b.p]].add(this.bones[i]); });
    this.bone = Object.fromEntries(this.bones.map((b) => [b.name, b]));
    this.add(this.bones[0]);
    this.updateMatrixWorld(true);
    this.skeleton = new T.Skeleton(this.bones);
    this.meshes = [];
    const shirt = model.parts.find((p) => p.opt.style === 'shirt')?.opt;
    this.shirt = shirt;
    model.parts.forEach((p, i) => {
      const geo = model.geos[i];
      const mat = p.kind === 'fur' ? skinMaterial({ wet: model.name === 'frog' }) : p.kind === 'cloth' ? clothMaterial(p.opt, shirt) : plainMaterial(p.kind, p.opt);
      this.addMesh(geo, mat);
      if (p.kind === 'fur' && shells) {
        const ig = new T.InstancedBufferGeometry();
        ig.index = geo.index;
        for (const [k, a] of Object.entries(geo.attributes)) ig.setAttribute(k, a);
        ig.instanceCount = shells;
        const m = this.addMesh(ig, furMaterial(shells, FUR_LENGTH * (this.meta.animal ? 0.45 : 1)));
        m.castShadow = false;
        m.userData.fur = true;
      }
    });
    this.face();
    if (this.meta.dome) this.dome();
    this.rig = new Rig(this);
  }

  addMesh(geo, mat) {
    const m = new T.SkinnedMesh(geo, mat);
    m.bind(this.skeleton, new T.Matrix4());
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    this.add(m);
    this.meshes.push(m);
    return m;
  }

  face() {
    const headAt = new T.Vector3(...this.model.bones.find((b) => b.n === 'head').pos);
    this.eyes = [];
    for (const e of this.meta.eyes) for (const s of [1, -1]) {
      const g = new T.Group();
      g.position.set(e.c[0] * s, e.c[1], e.c[2]).sub(headAt);
      g.rotation.y = e.yaw * s;
      const mat = eyeMaterial(e);
      const eye = new T.Mesh(ball, mat);
      eye.scale.setScalar(e.r);
      const lidMat = plainMaterial('plain');
      lidMat.vertexColors = false;
      lidMat.color = new T.Color(e.lid || '#888888');
      lidMat.side = T.DoubleSide;
      lidMat.customProgramCacheKey = () => 'lid';
      const up = new T.Mesh(half, lidMat), low = new T.Mesh(half, lidMat);
      up.scale.setScalar(e.r * 1.09);
      low.scale.setScalar(e.r * 1.075);
      const lowG = new T.Group();
      lowG.rotation.z = Math.PI;
      lowG.add(low);
      g.add(eye, up, lowG);
      for (const m of [eye, up, low]) { m.receiveShadow = true; }
      let brow = null;
      if (e.brow) {
        const r = e.r;
        const curve = new T.CatmullRomCurve3([new T.Vector3(-r * 0.95, -r * 0.12, -r * 0.1), new T.Vector3(-r * 0.3, r * 0.12, r * 0.22), new T.Vector3(r * 0.45, r * 0.1, r * 0.18), new T.Vector3(r * 1.05, -r * 0.2, -r * 0.25)].map((v) => { v.x *= s; return v; }));
        const tg = new T.TubeGeometry(curve, 14, r * 0.17, 8);
        const pa = tg.attributes.position; // thinner at the ends
        for (let i = 0; i <= 14; i++) { const c = curve.getPoint(i / 14), k = Math.max(0.12, Math.sin((i / 14) * Math.PI) ** 0.6) * (1.25 - 0.5 * (i / 14)); for (let j = 0; j <= 8; j++) { const n = i * 9 + j; pa.setXYZ(n, c.x + (pa.getX(n) - c.x) * k, c.y + (pa.getY(n) - c.y) * k * 1.15, c.z + (pa.getZ(n) - c.z) * k); } }
        tg.computeVertexNormals();
        brow = new T.Mesh(tg, new T.MeshStandardMaterial({ color: e.brow, roughness: 0.9 }));
        brow.position.set(0, r * e.browAt, r * 0.42);
        brow.userData.y = r * e.browAt;
        g.add(brow);
      }
      if (e.lashes) {
        const lm = new T.MeshStandardMaterial({ color: 0x14101a, roughness: 0.6 });
        for (let i = 0; i < 5; i++) {
          const a = (-0.75 + i * 0.42) * s + 0.25 * s;
          const c = new T.QuadraticBezierCurve3(new T.Vector3(Math.sin(a), 0, Math.cos(a)), new T.Vector3(Math.sin(a) * 1.25, 0.02, Math.cos(a) * 1.25), new T.Vector3(Math.sin(a) * 1.42, 0.3, Math.cos(a) * 1.36));
          const l = new T.Mesh(new T.TubeGeometry(c, 6, 0.045 - i * 0.002, 5), lm);
          up.add(l);
        }
      }
      this.bone.head.add(g);
      this.eyes.push({ g, eye, up, low, brow, s, r: e.r, u: mat.userData.u, yaw: e.yaw * s, wide: e.pupil !== 'round' });
    }
  }

  /** Major Grodd's helmet. */
  dome() {
    const { c, r } = this.meta.dome;
    const m = new T.Mesh(new T.SphereGeometry(r, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.8), new T.MeshPhysicalMaterial({ color: 0xdff2ff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.13, clearcoat: 1, side: T.FrontSide, depthWrite: false }));
    m.position.set(c[0], c[1], c[2]).sub(new T.Vector3(...this.model.bones.find((b) => b.n === 'chest').pos));
    m.renderOrder = 5;
    this.bone.chest.add(m);
  }

  setShells(n) {
    for (const m of this.meshes) if (m.userData.fur) { m.visible = n > 0; m.geometry.instanceCount = Math.max(1, n); m.material.userData.u.uShells.value = Math.max(1, n); }
  }

  dispose() {
    this.removeFromParent();
    for (const m of this.meshes) { m.material.uniforms?.print?.value?.dispose?.(); m.material.dispose(); }
    this.skeleton.dispose();
  }
}
