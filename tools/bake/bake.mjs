// Bakes the cast into web/models/*.bin.   node tools/bake/bake.mjs [name...]
import { writeFileSync } from 'node:fs';
import { bake, ready, ell, hex } from './sdf.mjs';
import { CAST, cat } from './cast.mjs';

await ready;
const names = process.argv.slice(2);
const all = { ...CAST, cat };
// Spectators: everything in one coarse mesh with painted clothes and eyes.
function spectator(meta, bones, parts) {
  const shirt = parts.find((p) => p.opt?.style === 'shirt')?.opt;
  const pat = (x, y, z) => {
    const s = shirt, [a, b, c] = [hex(s.c1), hex(s.c2), hex(s.c3)];
    if (['stripe', 'sailor'].includes(s.pattern)) return Math.sin(y * 70) > 0.3 ? b : a;
    if (s.pattern === 'panel') return z > 0 && Math.abs(Math.abs(x) - s.w * 0.56) < 0.045 ? b : a;
    if (s.pattern === 'plaid') return Math.sin(y * 45) * Math.sin((x + z) * 45) > 0.1 ? c : a;
    if (s.pattern === 'tux') return z > 0 && Math.abs(x) < (y - s.hem) * 0.35 ? b : a;
    return a;
  };
  const m = { kind: 'plain', opt: {}, pos: [], nor: [], col: [], joints: [], weights: [], index: [] };
  const put = (part) => {
    const g = bake(part, bones), n = m.pos.length / 3;
    for (let i = 0; i < g.pos.length / 3; i++) {
      const [x, y, z] = g.pos.slice(i * 3, i * 3 + 3);
      const st = part.kind === 'cloth' ? part.opt.style : '';
      const c = st === 'shirt' ? pat(x, y, z) : st === 'trim' ? hex(shirt.c3) : st ? hex(part.opt.color) : g.col.slice(i * 4, i * 4 + 3);
      m.col.push(...c, 1);
    }
    for (const k of ['pos', 'nor', 'joints', 'weights']) for (const v of g[k]) m[k].push(v);
    for (const v of g.index) m.index.push(v + n);
  };
  for (const p of parts) if (p.kind !== 'wet') put({ ...p, prims: p.kind === 'fur' ? p.prims : p.prims.map((q) => ({ ...q, f: (x, y, z) => q.f(x, y, z) - 0.008 })), cell: Math.max(0.02, p.cell * 1.9), keep: 0.3, error: 0.014 });
  for (const e of meta.eyes) for (const s of [1, -1]) {
    const c = [e.c[0] * s, e.c[1], e.c[2]];
    put({ kind: 'plain', bone: 'head', cell: e.r * 0.3, keep: 0.8, prims: [{ f: ell(c, e.r * 1.02), k: 0, aux: 0, color: (x, y, z) => (Math.hypot(x - c[0] - s * e.r * 0.12, y - c[1]) < e.r * 0.5 && z > c[2] ? [0.03, 0.03, 0.03] : [1, 1, 1]) }] });
  }
  return m;
}

const jobs = Object.entries(all).flatMap(([n, make]) => [[n, make, false], ...(n === 'cat' ? [] : [[n + '.lod', make, true]])]).filter(([n]) => !names.length || names.some((x) => n === x || n === x + '.lod' || (x === 'lod' && n.endsWith('.lod'))));
for (const [name, make, lod] of jobs) {
  const t0 = Date.now();
  const { meta, bones, parts } = make();
  const chunks = [], list = [];
  let size = 0;
  const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const pad = (4 - (b.length % 4)) % 4; const at = size; chunks.push(b, Buffer.alloc(pad)); size += b.length + pad; return at; };
  let tris = 0;
  for (const p of lod ? [null] : parts) {
    const m = lod ? spectator(meta, bones, parts) : bake(p, bones);
    const nv = m.pos.length / 3;
    if (!nv) { console.warn(`  ${name}: empty ${m.kind}`); continue; }
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
    const ext = hi.map((v, i) => Math.max(1e-6, v - lo[i]));
    const at = {
      pos: push(Uint16Array.from(m.pos, (v, i) => Math.round(((v - lo[i % 3]) / ext[i % 3]) * 65535))),
      nor: push(Int8Array.from(m.nor, (v) => Math.round(v * 127))),
      col: push(Uint8Array.from(m.col, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255))),
      jnt: push(Uint8Array.from(m.joints)), wgt: push(Uint8Array.from(m.weights)),
      idx: push(nv < 65536 ? Uint16Array.from(m.index) : Uint32Array.from(m.index)),
    };
    list.push({ kind: m.kind, opt: m.opt, nv, ni: m.index.length, wide: nv >= 65536, lo, ext, at });
    tris += m.index.length / 3;
  }
  const head = Buffer.from(JSON.stringify({ name, meta, bones, parts: list }));
  const pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length + pad.length);
  const out = Buffer.concat([len, head, pad, ...chunks]);
  writeFileSync(new URL(`../../web/models/${name}.bin`, import.meta.url), out);
  console.log(`${name.padEnd(9)} ${list.length} parts ${tris} triangles ${(out.length / 1024).toFixed(0)} KiB ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
