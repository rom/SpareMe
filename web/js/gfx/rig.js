// The puppet strings. A pose is a set of numbers (hip offset, spine angles,
// hand and foot targets, face); the rig turns it into bone rotations with
// two-bone inverse kinematics, so one animation fits a duck and a moose.

import { Vector3, Quaternion, Matrix4, Euler } from '../../vendor/three.js';

// Fields of a pose with their neutral values. Hands: outward, up, forward
// from the shoulder in arm lengths. Feet: metres from their rest place on a
// normal leg. Angles in radians.
export const FIELDS = {
  hx: 0, hy: 0, hz: 0, // hips
  hrx: 0, hry: 0, hrz: 0,
  srx: 0, sry: 0, srz: 0, // spine and chest share this
  nrx: 0, nry: 0, nrz: 0, // head
  jaw: 0, ear: 0, earW: 0,
  lx: 0.45, ly: -0.82, lz: 0.12, rx: 0.45, ry: -0.82, rz: 0.12, // hands
  lpx: 0.5, lpy: -0.2, lpz: -1, rpx: 0.5, rpy: -0.2, rpz: -1, // elbows point here
  lwx: 0, lwy: 0, lwz: 0, rwx: 0, rwy: 0, rwz: 0, // wrists
  lg: 0.25, rg: 0.25, // grip 0..1
  lfx: 0, lfy: 0, lfz: 0, lfr: 0, lft: 0.12, rfx: 0, rfy: 0, rfz: 0, rfr: 0, rft: 0.12, // feet, r = pitch, t = toes out
  tx: 0, ty: 0, tz: 0, // tail
  yaw: 0, up: 0, // whole body
  lidU: 0, lidL: 0, browU: 0, browT: 0, gx: 0, gy: 0, pupil: 1, dizzy: 0, // face
};
export const KEYS = Object.keys(FIELDS);
export const neutral = () => ({ ...FIELDS });

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3(), dir = new Vector3(), hinge = new Vector3();
const m1 = new Matrix4(), m2 = new Matrix4(), q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), e1 = new Euler();

function basis(d, pole, m) {
  v3.copy(d).normalize();
  v4.copy(pole).addScaledVector(v3, -pole.dot(v3));
  if (v4.lengthSq() < 1e-6) v4.set(0, 0, 1).addScaledVector(v3, -v3.z);
  v4.normalize();
  hinge.crossVectors(v3, v4);
  return m.makeBasis(v3, v4, hinge);
}

export class Rig {
  constructor(ch) {
    this.ch = ch;
    const rest = (n) => new Vector3(...ch.model.bones.find((b) => b.n === n)?.pos || [0, 0, 0]);
    this.isBiped = !!ch.bone.uarmL;
    this.blink = 1 + Math.random() * 3;
    this.time = Math.random() * 10;
    if (!this.isBiped) return;
    this.limbs = {};
    for (const [n, a, b, c, pole] of [['armL', 'uarmL', 'farmL', 'handL', [0.3, 0, -1]], ['armR', 'uarmR', 'farmR', 'handR', [-0.3, 0, -1]], ['legL', 'thighL', 'shinL', 'footL', [0, 0, 1]], ['legR', 'thighR', 'shinR', 'footR', [0, 0, 1]]]) {
      const A = rest(a), B = rest(b), C = rest(c), P = new Vector3(...pole);
      const u = B.clone().sub(A), l = C.clone().sub(B);
      this.limbs[n] = { a: ch.bone[a], b: ch.bone[b], c: ch.bone[c], A, B, C, L1: u.length(), L2: l.length(),
        iu: basis(u, P, new Matrix4()).clone().invert(), il: basis(l, P, new Matrix4()).clone().invert() };
    }
    this.legLen = ch.meta.legs;
    this.k = this.legLen / 0.42; // leg scale for feet and hips
  }

  /** Rotates a two-bone limb so that its end reaches target (character space). */
  limb(L, parentQ, parentPos, target, pole) {
    // shoulder / hip joint in character space
    v1.copy(L.a.userData.rest).applyQuaternion(parentQ).add(parentPos);
    dir.subVectors(target, v1);
    const max = (L.L1 + L.L2) * 0.999;
    let d = dir.length();
    if (d > max) { dir.multiplyScalar(max / d); d = max; }
    const min = Math.abs(L.L1 - L.L2) + 0.02;
    if (d < min) { dir.setLength(min); d = min; }
    // bend towards the pole
    const cosA = (L.L1 * L.L1 + d * d - L.L2 * L.L2) / (2 * L.L1 * d);
    const along = L.L1 * cosA, up = L.L1 * Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const n = v3.copy(dir).normalize();
    const p = v4.copy(pole).addScaledVector(n, -pole.dot(n));
    if (p.lengthSq() < 1e-6) p.set(0, 0, 1);
    p.normalize();
    const ux = n.x * along + p.x * up, uy = n.y * along + p.y * up, uz = n.z * along + p.z * up;
    const lx = dir.x - ux, ly = dir.y - uy, lz = dir.z - uz;
    q1.setFromRotationMatrix(m1.multiplyMatrices(basis(v2.set(ux, uy, uz), pole, m2), L.iu)); // upper, character space
    q2.setFromRotationMatrix(m1.multiplyMatrices(basis(v2.set(lx, ly, lz), pole, m2), L.il)); // lower
    L.a.quaternion.copy(q3.copy(parentQ).invert()).multiply(q1);
    L.b.quaternion.copy(q3.copy(q1).invert()).multiply(q2);
    L.q = (L.q || new Quaternion()).copy(q2);
  }

  apply(p, dt = 0.016) {
    this.time += dt;
    this.faceOf(p, dt);
    if (!this.isBiped) return;
    const b = this.ch.bone, k = this.k;
    b.root.position.set(0, p.up, 0);
    b.root.rotation.set(0, p.yaw, 0);
    const hips = b.hips.userData.rest;
    b.hips.position.set(hips.x + p.hx * k, hips.y + p.hy * k, hips.z + p.hz * k);
    b.hips.rotation.set(p.hrx, p.hry, p.hrz);
    b.spine.rotation.set(p.srx * 0.5, p.sry * 0.5, p.srz * 0.5);
    b.chest.rotation.set(p.srx * 0.5, p.sry * 0.5, p.srz * 0.5);
    b.neck.rotation.set(p.nrx * 0.4, p.nry * 0.4, p.nrz * 0.4);
    b.head.rotation.set(p.nrx * 0.6, p.nry * 0.6, p.nrz * 0.6);
    // character-space transforms down the spine (without root)
    const hq = (this.hq ||= new Quaternion()).copy(b.hips.quaternion);
    const hp = (this.hp ||= new Vector3()).copy(b.hips.position);
    const sp = (this.sp ||= new Vector3()).copy(b.spine.position).applyQuaternion(hq).add(hp);
    const sq = (this.sq ||= new Quaternion()).copy(hq).multiply(b.spine.quaternion);
    const cp = (this.cp ||= new Vector3()).copy(b.chest.position).applyQuaternion(sq).add(sp);
    const cq = (this.cq ||= new Quaternion()).copy(sq).multiply(b.chest.quaternion);
    const t = (this.t ||= new Vector3()), pole = (this.pole ||= new Vector3());
    for (const [n, s, c] of [['armL', 1, 'l'], ['armR', -1, 'r']]) {
      const L = this.limbs[n], len = L.L1 + L.L2;
      t.set(p[c + 'x'] * s, p[c + 'y'], p[c + 'z']).multiplyScalar(len).add(L.a.userData.rest).applyQuaternion(cq).add(cp);
      pole.set(p[c + 'px'] * s, p[c + 'py'], p[c + 'pz']).applyQuaternion(cq);
      this.limb(L, cq, cp, t, pole);
      L.c.quaternion.setFromEuler(e1.set(p[c + 'wx'], p[c + 'wy'] * s, p[c + 'wz'] * s));
      const f = b[s > 0 ? 'fingL' : 'fingR'], g = p[c + 'g'];
      f.rotation.set(0, 0, -s * g * 1.5);
    }
    for (const [n, s, c] of [['legL', 1, 'lf'], ['legR', -1, 'rf']]) {
      const L = this.limbs[n];
      const pitch = p[c + 'r'];
      // the ankle rises when the heel lifts
      t.set(L.C.x + p[c + 'x'] * s * k, L.C.y + p[c + 'y'] * k + Math.max(0, Math.sin(pitch)) * 0.09, L.C.z + p[c + 'z'] * k);
      pole.set(p[c + 't'] * s, 0, 1);
      this.limb(L, hq, hp, t, pole);
      e1.set(pitch, p[c + 't'] * s, 0, 'YXZ');
      L.c.quaternion.copy(q3.copy(L.q).invert()).multiply(q1.setFromEuler(e1));
    }
    if (b.tail1) {
      b.tail1.rotation.set(p.tx * 0.5, p.ty, p.tz * 0.4);
      b.tail2.rotation.set(p.tx * 0.7, p.ty * 0.9, p.tz * 0.5);
      b.tail3.rotation.set(p.tx * 0.9, p.ty * 0.8, p.tz * 0.6);
    }
    const w = Math.sin(this.time * 2.1) * 0.03 + p.earW;
    b.earL.rotation.set(0, 0, p.ear + w);
    b.earR.rotation.set(0, 0, -p.ear + w);
    b.jaw.rotation.set(p.jaw * 0.55, 0, 0);
  }

  faceOf(p, dt) {
    this.blink -= dt;
    let bl = 0;
    if (this.blink < 0.16) bl = Math.sin((Math.max(0, this.blink) / 0.16) * Math.PI);
    if (this.blink < 0) this.blink = 1.5 + Math.random() * 4;
    for (const e of this.ch.eyes) {
      // lidU: -1 wide open, 0 relaxed, 1 closed
      const open = e.wide ? -0.62 : -0.42;
      const u = open + (p.lidU > 0 ? p.lidU * 0.72 : p.lidU * 0.5), l = -0.95 + p.lidL * 0.7;
      e.up.rotation.x = Math.max(u, open + bl * 1.0 + (p.lidU > 0 ? 0 : 0));
      e.low.rotation.x = -(-Math.max(l, -0.95 + bl * 0.45)) * 1;
      e.eye.rotation.set(-p.gy * 0.45, p.gx * 0.55 - e.yaw * 0.75, 0);
      e.u.uPupil.value = 0.42 * p.pupil;
      e.u.uDizzy.value = p.dizzy;
      if (e.brow) { e.brow.position.y = e.brow.userData.y + e.r * (0.42 * p.browU - Math.max(0, p.lidU) * 0.25); e.brow.rotation.z = p.browT * 0.5 * -e.s; }
    }
  }
}
