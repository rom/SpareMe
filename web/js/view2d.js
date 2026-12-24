// The 2D view: the lane from above and the pins from the front, drawn as a
// cartoon on a plain canvas. Offers the same calls as gfx/stage.js, so the
// game does not know which of the two it is talking to.

import { LANE, PINS, BALLS } from './core/specs.js';
import { ALLEYS } from './core/data.js';
import { RELEASE, MOODS } from './gfx/anim.js';
import { feel, react } from './gfx/moods.js';
import { portrait, poster } from './art.js';

const LOOK = {
  classic: { bg: ['#1c1240', '#3b1d63'], a: '#d9a05f', b: '#c98c4b', gut: '#23263a', edge: '#ff4f9a', pin: '#ffffff', band: '#e0202f' },
  ship: { bg: ['#1f6fae', '#0f3f6d'], a: '#c99b66', b: '#b98a55', gut: '#5fb6dd', edge: '#ffffff', pin: '#fdf8ee', band: '#1f4f9a' },
  ice: { bg: ['#173a63', '#4aa3c7'], a: '#cdeefc', b: '#b8e2f5', gut: '#7fbfdc', edge: '#ffffff', pin: '#eefaff', band: '#4aa3e0' },
  moon: { bg: ['#0a0b1c', '#2b2d4a'], a: '#5c6486', b: '#4f5676', gut: '#1b1d2c', edge: '#35d6ff', pin: '#f4f6ff', band: '#ff8a2a' },
  viking: { bg: ['#2a130a', '#5b2c12'], a: '#8f5a30', b: '#7c4b25', gut: '#2c1a0e', edge: '#c58f3a', pin: '#f0dcb8', band: '#7a3b12' },
  sushi: { bg: ['#4a1c17', '#9c3f2a'], a: '#4a4b52', b: '#3f4046', gut: '#1e1f24', edge: '#f0b04a', pin: '#fffaf0', band: '#14241b' },
  haunted: { bg: ['#120a24', '#2f1a52'], a: '#4a3a5e', b: '#40314f', gut: '#150e20', edge: '#4fe07a', pin: '#eafff0', band: '#5b2a86' },
  palace: { bg: ['#4d0d18', '#8a1c34'], a: '#f3ead6', b: '#a3263f', gut: '#c9962e', edge: '#ffd23f', pin: '#ffe08a', band: '#8a1c34' },
};
const pics = new Map();
const pic = (src) => { if (!pics.has(src)) { const i = new Image(); i.src = src; pics.set(src, i); } const i = pics.get(src); return i.complete && i.naturalWidth ? i : null; };

class Pin2 {
  constructor(i, d) { Object.assign(this, { i, d, mood: d.special === 'friend' ? 'asleep' : 'calm', pose: 'rest', t: Math.random() * 9, y: 0, vy: 0, until: 0 }); this.base = this.mood; }
  act(mood, pose, dur = 0) { this.mood = mood; this.pose = pose; this.until = dur; }
  hop(v = 1.2) { this.vy = Math.abs(v) * 0.6; }
  update(dt) { this.t += dt; if (this.until > 0 && (this.until -= dt) <= 0) { this.mood = this.base; this.pose = 'rest'; } this.y += this.vy * dt; this.vy -= 6 * dt; if (this.y < 0) { this.y = 0; this.vy = 0; } }
}

export class View2D {
  constructor(canvas) {
    this.canvas = canvas; this.c = canvas.getContext('2d');
    this.t = 0; this.pins = []; this.bits = []; this.standX = 0; this.phase = 'hold'; this.at = 0; this.cast = []; this.sweepT = -1; this.shake = 0; this.crowdJump = 0;
    this.pinRect = null; this.resize();
  }
  setQuality() {}
  resize() {
    const d = Math.min(3, devicePixelRatio || 1), w = innerWidth, h = innerHeight; this.w = w; this.h = h; this.d = d;
    this.canvas.width = w * d; this.canvas.height = h * d;
    const tall = w < h * 0.85;
    // lane strip and pin window
    if (tall) { const pw = Math.min(w * 0.94, h * 0.4); this.win = { x: (w - pw) / 2, y: h * 0.155, w: pw, h: pw * 0.72 }; const y0 = this.win.y + this.win.h + 14; this.strip = { x: w / 2, y: y0, w: Math.min(w * 0.42, 260), h: h * 0.88 - y0 }; } else { const lw = Math.min(w * 0.2, h * 0.36); this.strip = { x: w * 0.34, y: h * 0.175, w: lw, h: h * 0.62 }; const pw = Math.min(w * 0.42, h * 0.78); this.win = { x: w * 0.53, y: h * 0.18, w: pw, h: pw * 0.72 }; }
    this.kx = this.strip.w / (2 * (LANE.half + LANE.gutter) + 0.12);
  }
  unload() {}
  load(id, { animals } = {}) { this.id = id; this.look = LOOK[id]; this.fans = (animals || ['raccoon', 'duck', 'hippo', 'frog', 'penguin', 'goat', 'moose', 'bear']).slice(0, 8); }
  setLane(l, pin, bumpers) { this.l = l; this.pinType = pin; this.bumpers = bumpers; this.pins = l.sim.pins.map((p) => new Pin2(p.i, p.d)); for (const p of this.pins) p.linked = l.sim.links.some((x) => x.a === p.i || x.b === p.i); this.place(l.sim.snapshot()); }
  setBall(color, type) { this.color = color; this.r = BALLS[type].r; }
  async setCast(names, active) { this.cast = names; this.actor = active; this.phase = 'hold'; this.at = 0; for (const n of names) pic(poster(n)); }
  standAt(x) { this.standX = x; }
  phaseHold() { this.phase = 'hold'; this.at = 0; }
  throwNow() { this.phase = 'throw'; this.at = 0; }
  releaseReached() { return this.phase !== 'throw' || this.at >= RELEASE * 0.6; }
  guide(p) { this.path = p; }
  showOil(v) { this.oil = v; }
  crowdMood(k) { this.crowdJump = k === 'cheer' ? 4 : k === 'clap' ? 2 : 0; }
  pinList() { return this.pins; }
  place(s) { this.snap = s; }
  feel(kind, o) { feel(this.pins, this.l.sim, kind, o); }
  mood(name, kind) { return MOODS[name][kind][0]; }
  emote(clip) { this.phase = 'emote'; this.at = 0; this.happy = !['facepalm', 'slump', 'stomp', 'shock'].includes(clip); }
  view(mode) { this.mode = mode; }
  sweep(up, swap, fresh, speed = 1) { return new Promise((done) => { this.sweepT = 0; this.sw = { up: new Set(up), swap, fresh, speed, done }; }); }
  stopSweep() { this.sweepT = -1; }
  screen() {}
  confetti() { const c = ['#ff4f7b', '#25c8ff', '#ffd23f', '#7dff6a', '#b28bff', '#fff']; for (let i = 0; i < 160; i++) this.bits.push({ x: Math.random() * this.w, y: -20 - Math.random() * this.h * 0.4, vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160, s: 5 + Math.random() * 7, c: c[i % 6], a: Math.random() * 6, life: 4 }); }
  pinEvent(e) {
    react(this.pins, e);
    if (['impact', 'ballpin', 'pinpin', 'obstacle', 'gutter', 'bumper', 'portal'].includes(e.type)) {
      const n = e.type === 'impact' ? 26 : 5, deck = e.z < -17.2, [x, y] = deck ? this.front(e.x, e.y || 0.15, e.z) : this.top(e.x, e.z);
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.3, v = 60 + Math.random() * 240 * (e.power || 0.5); this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 3 + Math.random() * 6, c: i % 2 ? '#fff2b0' : '#ffb84a', a, life: 0.45, star: true }); }
      if (e.type === 'impact' && !this.calm) this.shake = 1;
    }
  }
  top(x, z) { const s = this.strip; return [s.x + x * this.kx, s.y + s.h * (1 + z / 20.2) - 6]; }
  front(x, y, z) { const w = this.win, k = w.w / 1.62, q = (z - LANE.headPin) / 0.9; return [w.x + w.w / 2 + x * k * (1 + q * 0.12), w.y + w.h * 0.84 + q * w.h * 0.3 - y * k]; }
  pinSpot(i) { const k = 7 * (i + 1); return this.snap ? this.front(this.snap[k], this.snap[k + 1] + 0.42, this.snap[k + 2]) : null; }
  speechSpot(n) { if (n !== this.actor) return [this.w * 0.1, this.h * 0.7]; return this.bowlerAt && [this.bowlerAt[0], this.bowlerAt[1]]; }

  update(dt, gt = dt) {
    this.t += dt; this.at += gt; this.shake = Math.max(0, this.shake - dt * 3); this.crowdJump = Math.max(0, this.crowdJump - dt);
    for (const p of this.pins) p.update(gt);
    for (const b of this.bits) { b.x += b.vx * dt; b.y += b.vy * dt; if (b.star) b.vy += 500 * dt; else b.x += Math.sin(this.t * 3 + b.a) * 0.6; b.a += dt * 4; b.life -= dt; }
    this.bits = this.bits.filter((b) => b.life > 0 && b.y < this.h + 20);
    if (this.sweepT >= 0) { const w = this.sw; this.sweepT += gt * w.speed; if (this.sweepT > 1 && w.swap) { const f = w.swap; w.swap = null; f(); } if (this.sweepT > 1.9) { this.sweepT = -1; w.done(); } }
  }

  render() {
    const { c, d, w, h, look: L } = this; if (!L || !this.l) return;
    c.setTransform(d, 0, 0, d, 0, 0);
    if (this.shake) c.translate(Math.sin(this.t * 60) * this.shake * 7, Math.cos(this.t * 47) * this.shake * 5);
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, L.bg[0]); g.addColorStop(1, L.bg[1]); c.fillStyle = g; c.fillRect(-20, -20, w + 40, h + 40);
    c.globalAlpha = 0.07; c.fillStyle = '#fff'; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(w * 0.5, -h * 0.2); const a = i * 0.7 + this.t * 0.03; c.lineTo(w * 0.5 + Math.cos(a) * w * 1.3, -h * 0.2 + Math.sin(a) * w * 1.3); c.lineTo(w * 0.5 + Math.cos(a + 0.25) * w * 1.3, -h * 0.2 + Math.sin(a + 0.25) * w * 1.3); c.fill(); } c.globalAlpha = 1;
    this.drawLane(); this.drawDeck(); this.drawBowler();
    for (const b of this.bits) { c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.globalAlpha = Math.min(1, b.life * 3); c.fillStyle = b.c; if (b.star) { c.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? b.s * 0.4 : b.s, a = (i / 8) * 6.283; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); } else c.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * 0.66); c.restore(); }
  }
  round(x, y, w, h, r) { const c = this.c; c.beginPath(); c.roundRect(x, y, w, h, r); }

  drawLane() {
    const { c, look: L, strip: S, kx } = this, H = LANE.half * kx, G = LANE.gutter * kx, sim = this.l.sim, surf = sim.surface;
    const [, y0] = this.top(0, 0), [, y1] = this.top(0, LANE.tail), tilt = surf.tiltAt(sim.time);
    c.save(); c.translate(S.x, 0); c.rotate(tilt * 3); c.translate(-S.x, 0);
    c.fillStyle = '#0006'; this.round(S.x - S.w / 2 - 6, y1 - 12, S.w + 12, S.h + 40, 18); c.fill();
    c.fillStyle = L.gut; c.fillRect(S.x - H - G, y1, 2 * (H + G), y0 - y1);
    c.fillStyle = L.edge; c.fillRect(S.x - H - G - 5, y1, 5, y0 - y1); c.fillRect(S.x + H + G, y1, 5, y0 - y1);
    const n = 13; for (let i = 0; i < n; i++) { c.fillStyle = i % 2 ? L.a : L.b; c.fillRect(S.x - H + (2 * H * i) / n, y1, (2 * H) / n + 0.6, y0 - y1); }
    if (surf.belt) { c.fillStyle = '#f0b04a'; for (let b = 0; b < 4; b++) for (let i = -3; i < 4; i++) { const dir = b % 2 ? -1 : 1, x = ((((i * 0.16 + dir * sim.time * 0.42) % 1.04) + 1.56) % 1.04) - 0.52, [px, py] = this.top(x, -(b + 0.5) * 4.575); c.beginPath(); c.moveTo(px - 6 * dir, py - 14); c.lineTo(px + 8 * dir, py); c.lineTo(px - 6 * dir, py + 14); c.fill(); } }
    if (this.oil) { for (let i = 0; i < 16; i++) for (let j = 0; j < 40; j++) { const a = surf.oil.amount((i / 7.5) - 1, j / 40); if (a < 0.03) continue; c.fillStyle = `rgba(70,150,255,${a * 0.5})`; const [x, y] = this.top((i / 16 - 0.5) * 2 * LANE.half, (LANE.headPin * (j + 1)) / 40); c.fillRect(x, y, (2 * H) / 16 + 0.5, (18.3 / 40 / 20.2) * S.h + 0.5); } }
    const ins = this.l.setup.insets; if (ins) { const s = ins.left ? -1 : 1, iw = (ins.left || ins.right) * kx, [, a] = this.top(0, ins.z1), [, b] = this.top(0, ins.z0); c.fillStyle = L.gut; c.fillRect(s < 0 ? S.x - H : S.x + H - iw, a, iw, b - a); c.strokeStyle = '#ffd23f'; c.lineWidth = 2; c.strokeRect(s < 0 ? S.x - H : S.x + H - iw, a, iw, b - a); }
    for (const q of this.l.setup.zones) { const [x, y] = this.top(q.x, q.z), zw = q.w * kx, zh = (q.d / 20.2) * S.h; c.fillStyle = { wasabi: '#7dc242cc', cola: '#4a2412cc', boost: '#ffb84a99', banana: '#ffe45e00' }[q.kind] || '#fff4'; this.round(x - zw / 2, y - zh / 2, zw, zh, 8); c.fill(); if (q.kind === 'banana') { c.font = '26px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffe45e'; c.beginPath(); c.arc(x, y - 6, 13, 0.3, 2.8); c.arc(x, y - 13, 13, 2.4, 0.7, true); c.fill(); } }
    c.fillStyle = '#6b1f1acc'; for (let i = -3; i <= 3; i++) { const [x, y] = this.top(i * 0.132, -4.8 + Math.abs(i) * 0.42); c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x + 4, y + 5); c.lineTo(x - 4, y + 5); c.fill(); }
    if (this.bumpers) { c.fillStyle = '#ffd23f'; c.fillRect(S.x - H - 4, y1, 5, y0 - y1); c.fillRect(S.x + H - 1, y1, 5, y0 - y1); }
    c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(S.x - H, y0); c.lineTo(S.x + H, y0); c.stroke();
    if (this.path && this.path.length > 1) { c.strokeStyle = '#ffe45e'; c.lineWidth = 5; c.lineCap = 'round'; c.setLineDash([3, 13]); c.lineDashOffset = -this.t * 40; c.beginPath(); for (const [x, z] of this.path) c.lineTo(...this.top(x, z)); c.stroke(); c.setLineDash([]); }
    // obstacles, pins as dots, ball
    const s = this.snap, base = 7 * (1 + sim.pins.length);
    sim.obstacles.forEach((o, i) => {
      const k = base + i * 7, [x, y] = this.top(s[k], s[k + 2]), ow = (o.w || (o.r || 0.1) * 2) * kx, oh = Math.max(10, ((o.d || 0.12) / 20.2) * S.h); c.save(); c.translate(x, y); c.lineWidth = 2; c.strokeStyle = '#0008';
      if (o.type === 'spinner') { c.rotate(-2 * Math.atan2(s[k + 4], s[k + 6])); c.fillStyle = '#d9dee6'; this.round(-ow / 2, -5, ow, 10, 5); c.fill(); c.stroke(); c.fillStyle = '#ffcf5a'; c.beginPath(); c.arc(0, 0, 8, 0, 7); c.fill(); } else if (o.type === 'cat') { c.fillStyle = '#f0983a'; c.beginPath(); c.ellipse(0, 0, 20, 11, 0, 0, 7); c.fill(); c.stroke(); const dir = o.dir || 1; c.beginPath(); c.arc(dir * 19, -4, 10, 0, 7); c.fill(); c.stroke(); for (const e of [-5, 5]) { c.beginPath(); c.moveTo(dir * 19 + e - 4, -11); c.lineTo(dir * 19 + e, -19); c.lineTo(dir * 19 + e + 4, -11); c.fill(); } c.lineWidth = 6; c.strokeStyle = '#c96a18'; c.beginPath(); c.moveTo(-dir * 18, 0); c.quadraticCurveTo(-dir * 34, Math.sin(this.t * 3) * 14, -dir * 36, -12); c.stroke(); } else if (o.type === 'portal') { this.swirl(0, 0, ow / 2, 0); const [a, b] = this.top(o.toX, o.toZ); this.swirl(a - x, b - y, ow / 2, 2); } else if (o.type === 'bumper') { c.fillStyle = '#e8364f'; c.beginPath(); c.arc(0, 0, ow / 2, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#ffe45e'; c.beginPath(); c.arc(0, 0, ow / 4, 0, 7); c.fill(); } else if (o.type === 'ramp') { const zh = (o.d / 20.2) * S.h; c.fillStyle = '#cf9a5c'; c.fillRect(-ow / 2, -zh / 2, ow, zh); c.fillStyle = '#ff8a2a'; for (let j = 0; j < 3; j++) { const yy = zh / 2 - 12 - j * 12; c.beginPath(); c.moveTo(-14, yy); c.lineTo(0, yy - 9); c.lineTo(14, yy); c.lineTo(14, yy + 4); c.lineTo(0, yy - 5); c.lineTo(-14, yy + 4); c.fill(); } } else { c.fillStyle = { ice: '#d8f3ff', rock: '#8a8b94', shield: '#a3262a', gold: '#ffcf5a', tomb: '#7d778f', plate: '#fff' }[o.skin] || '#a87440'; this.round(-ow / 2, -oh / 2, ow, oh, 4); c.fill(); c.stroke(); } c.restore();
    });
    if (this.sweepT < 0) for (const p of this.pins) { const k = 7 * (p.i + 1); if (sim.pins[p.i]?.gone || s[k + 1] < -0.3) continue; const [x, y] = this.top(s[k], s[k + 2]); c.fillStyle = p.d.special === 'gold' ? '#ffcf5a' : p.d.special === 'friend' ? '#7ac2ff' : L.pin; c.beginPath(); c.arc(x, y, Math.max(3, 0.05 * kx), 0, 7); c.fill(); c.strokeStyle = '#0006'; c.lineWidth = 1; c.stroke(); }
    if (!this.inHand && s[1] > -4 && s[2] > -20.4) { const [x, y] = this.top(s[0], s[2]); this.drawBall(x, y, this.r * kx * 1.15, s[2] * 6); }
    c.restore();
    // the audience along the lane
    const m = Math.floor(this.fans.length / 2), sz = Math.min(54, S.h / 9); this.fans.forEach((f, i) => { const side = i < m ? -1 : 1, j = i % m, im = pic(portrait(f, this.crowdJump > 0 ? 'happy' : 'calm')); if (!im) return; const x = S.x + side * (S.w / 2 + sz * 0.8), y = S.y + S.h * (0.12 + (j / m) * 0.72), hop = this.crowdJump > 0 ? Math.abs(Math.sin(this.t * 8 + i)) * 14 : Math.sin(this.t * 1.5 + i) * 2; if (x > sz / 2 && (x < this.win.x - sz / 2 || y > this.win.y + this.win.h || y + sz < this.win.y)) c.drawImage(im, x - sz / 2, y - hop, sz, sz); });
  }
  swirl(x, y, r, ph) { const c = this.c; c.fillStyle = '#5a2ac0'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.strokeStyle = '#59e6ff'; c.lineWidth = 3; c.beginPath(); for (let i = 0; i < 40; i++) { const a = i * 0.35 - this.t * 4 + ph; c.lineTo(x + Math.cos(a) * r * (i / 40), y + Math.sin(a) * r * (i / 40)); } c.stroke(); }
  drawBall(x, y, r, a) { const c = this.c; c.fillStyle = '#0005'; c.beginPath(); c.ellipse(x + 3, y + 5, r, r * 0.9, 0, 0, 7); c.fill(); const g = c.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, '#fff'); g.addColorStop(0.25, this.color); g.addColorStop(1, '#000a'); c.fillStyle = this.color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = g; c.fill(); c.fillStyle = '#0009'; for (const q of [0, 0.7, 1.9]) { const yy = Math.sin(a + q), zz = Math.cos(a + q); if (zz > 0) { c.beginPath(); c.arc(x + (q - 0.9) * r * 0.25, y + yy * r * 0.7, r * 0.12, 0, 7); c.fill(); } } }

  /** The window with the pins from the front. */
  drawDeck() {
    const { c, look: L, win: W, snap: s } = this, sim = this.l.sim;
    c.save(); this.round(W.x - 6, W.y - 6, W.w + 12, W.h + 12, 20); c.fillStyle = L.edge; c.fill(); this.round(W.x, W.y, W.w, W.h, 15); c.clip();
    const g = c.createLinearGradient(0, W.y, 0, W.y + W.h); g.addColorStop(0, '#0b0a18'); g.addColorStop(0.55, L.bg[1]); g.addColorStop(1, '#0b0a18'); c.fillStyle = g; c.fillRect(W.x, W.y, W.w, W.h);
    const P = (x, z) => this.front(x, 0, z), quad = (x0, x1, z0, z1, col) => { c.fillStyle = col; c.beginPath(); for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) c.lineTo(...P(x, z)); c.fill(); };
    quad(-0.8, 0.8, -17.6, -19.25, L.gut); for (let i = 0; i < 13; i++) quad(-LANE.half + (i * 2 * LANE.half) / 13, -LANE.half + ((i + 1) * 2 * LANE.half) / 13, -17.6, -19.25, i % 2 ? L.a : L.b);
    const items = [];
    const T = this.sweepT, w = this.sw, lift = T < 0 ? 0 : T < 1 ? (w.fresh ? 0 : Math.min(1, T * 2)) : Math.max(0, 1 - (T - 1) / 0.75);
    for (const p of this.pins) { const k = 7 * (p.i + 1), q = sim.pins[p.i]; if (!q || q.gone || s[k + 1] < -0.6) continue; items.push([s[k + 2], () => this.drawPin(p, k, T < 0 ? 0 : T > 1 || w.up.has(p.i) ? lift : 0, T >= 0 && T < 1 && (w.fresh || !w.up.has(p.i)) ? T : 0)]); }
    if (!this.inHand && s[2] < -16.6 && s[1] > -4) items.push([s[2], () => { const [x, y] = this.front(s[0], s[1], s[2]); this.drawBall(x, y, (this.r * W.w) / 1.62, s[2] * 9); }]);
    items.sort((a, b) => a[0] - b[0]).forEach((i) => i[1]());
    if (T >= 0 && T < 1.3) { const y = W.y + W.h * (0.62 - 0.1 * T); c.fillStyle = '#d8162f'; c.fillRect(W.x, y - 200 * Math.max(0, 0.15 - T) * 4, W.w, W.h * 0.1); c.fillStyle = '#fff'; c.font = `${W.h * 0.06}px "Lilita One"`; c.textAlign = 'center'; c.fillText('SPARE ME!', W.x + W.w / 2, y + W.h * 0.072); }
    c.restore();
  }
  drawPin(p, k, lift, swept) {
    const { c, snap: s, win: W, look: L } = this, K = W.w / 1.62, qx = s[k + 3], qy = s[k + 4], qz = s[k + 5], qw = s[k + 6];
    const ax = 2 * (qx * qy - qw * qz), ay = 1 - 2 * (qx * qx + qz * qz), az = 2 * (qy * qz + qw * qx); // the pin's own up
    const [x, y] = this.front(s[k], s[k + 1] + p.y + lift * 0.9, s[k + 2] - swept * 0.9), prof = PINS[this.pinType].profile, top = prof.at(-1)[0];
    const dx = ax, dy = -(ay - az * 0.33), len = Math.hypot(dx, dy) || 1e-3, nx = -dy / len, ny = dx / len, up = ay > 0.9;
    const wob = up && p.mood !== 'calm' && p.mood !== 'smug' ? Math.sin(p.t * 28) * 0.6 : 0;
    const at = (h, r) => [x + (dx * h + nx * r) * K + wob, y + (dy * h + ny * r) * K];
    if (up) { c.fillStyle = '#0004'; c.beginPath(); c.ellipse(x, y + 1, 0.055 * K, 0.02 * K, 0, 0, 7); c.fill(); }
    if (up) for (const e of [-1, 1]) { c.fillStyle = '#e0202f'; c.beginPath(); c.ellipse(...at(0.008, e * 0.025), 0.022 * K, 0.013 * K, 0, 0, 7); c.fill(); }
    const body = p.d.special === 'gold' ? '#ffcf5a' : p.d.special === 'friend' ? '#bfe3ff' : L.pin;
    c.beginPath(); for (const [h, r] of prof) c.lineTo(...at(h, r)); for (const [h, r] of [...prof].reverse()) c.lineTo(...at(h, -r)); c.closePath(); c.fillStyle = body; c.lineJoin = 'round'; c.lineWidth = Math.max(1.5, K * 0.006); c.strokeStyle = '#1a1530'; c.fill(); c.stroke();
    if (len < 0.6) { c.beginPath(); c.arc(...at(prof[5]?.[0] ?? 0.1, 0), Math.max(...prof.map((q) => q[1])) * K, 0, 7); c.fill(); c.stroke(); }
    for (const [a, b] of PINS[this.pinType].stripes) { const r = (h) => { for (let i = 1; i < prof.length; i++) if (h <= prof[i][0]) { const [h0, r0] = prof[i - 1], [h1, r1] = prof[i]; return r0 + ((r1 - r0) * (h - h0)) / (h1 - h0 || 1); } return 0; }; c.fillStyle = L.band; c.beginPath(); c.lineTo(...at(a, r(a))); c.lineTo(...at(b, r(b))); c.lineTo(...at(b, -r(b))); c.lineTo(...at(a, -r(a))); c.fill(); }
    // arms
    const armY = top * 0.5, R = Math.max(...prof.map((q) => q[1])), pose = p.pose; c.lineWidth = K * 0.012; c.strokeStyle = '#1a1530'; c.lineCap = 'round';
    for (const e of [-1, 1]) { const hand = { up: [armY + 0.16 + 0.02 * Math.sin(p.t * 20 + e), R + 0.05], hips: [armY - 0.06, R + 0.004], cover: [top * 0.84, 0.03], wave: e > 0 ? [armY + 0.15, R + 0.05 + 0.02 * Math.sin(p.t * 9)] : [armY - 0.08, R + 0.03], point: e > 0 ? [armY + 0.03, R + 0.12] : [armY - 0.06, R], run: [armY + 0.06 * Math.sin(p.t * 18 + e * 2), R + 0.05], cross: [armY, 0.02] }[pose] || [armY - 0.09, R + 0.025]; const a = at(armY, e * R * 0.9), m = at((armY + hand[0]) / 2 - 0.01, e * (R + 0.06)), b = at(hand[0], e * hand[1]); c.beginPath(); c.moveTo(...a); c.quadraticCurveTo(...m, ...b); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(...b, K * 0.014, 0, 7); c.fill(); c.lineWidth = K * 0.004; c.stroke(); c.lineWidth = K * 0.012; }
    this.face(p, at, K);
    if (p.d.special === 'gold') { c.fillStyle = '#ffb300'; c.beginPath(); for (const [h, r] of [[0, -0.035], [0.05, -0.04], [0.025, -0.02], [0.06, 0], [0.025, 0.02], [0.05, 0.04], [0, 0.035]]) c.lineTo(...at(top + h - 0.012, r)); c.fill(); }
  }
  face(p, at, K) {
    const c = this.c, f = PINS[this.pinType].face, m = p.mood, r = K * 0.014, shut = m === 'asleep' || m === 'faint', wide = m === 'scared' || m === 'scream', blink = Math.sin(p.t * 1.3 + p.i) > 0.985;
    for (const e of [-1, 1]) {
      const [x, y] = at(f, e * 0.014);
      if (m === 'dizzy') { c.strokeStyle = '#1a1530'; c.lineWidth = K * 0.004; c.beginPath(); c.moveTo(x - r * 0.8, y - r * 0.8); c.lineTo(x + r * 0.8, y + r * 0.8); c.moveTo(x + r * 0.8, y - r * 0.8); c.lineTo(x - r * 0.8, y + r * 0.8); c.stroke(); continue; }
      if (shut || blink) { c.strokeStyle = '#1a1530'; c.lineWidth = K * 0.004; c.beginPath(); c.arc(x, y - r * 0.2, r * 0.8, 0.3, 2.8); c.stroke(); continue; }
      c.fillStyle = '#fff'; c.strokeStyle = '#1a1530'; c.lineWidth = K * 0.0025; c.beginPath(); c.ellipse(x, y, r * (wide ? 1.15 : 0.95), r * (wide ? 1.4 : 1.1), 0, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#1a1530'; c.beginPath(); c.arc(x + (m === 'smug' ? r * 0.3 : 0), y + r * 0.15, r * (wide ? 0.32 : 0.5), 0, 7); c.fill();
      if (m === 'smug' || m === 'angry') { c.fillStyle = this.look.pin; c.fillRect(x - r * 1.2, y - r * 1.35, r * 2.4, r * 1.0); c.beginPath(); c.moveTo(x - r, y - r * 0.35); c.lineTo(x + r, y - r * 0.35); c.stroke(); }
    }
    const [x, y] = at(f - 0.032, 0); c.strokeStyle = '#1a1530'; c.fillStyle = '#7a1230'; c.lineWidth = K * 0.0045; c.beginPath();
    if (m === 'scream' || m === 'laugh') { c.ellipse(x, y, r * 0.75, r * (m === 'scream' ? 1.0 : 0.7), 0, 0, 7); c.fill(); c.stroke(); } else if (m === 'happy') { c.arc(x, y - r * 0.5, r * 0.9, 0.3, 2.84); c.stroke(); } else if (m === 'smug') { c.moveTo(x - r * 0.7, y + r * 0.2); c.quadraticCurveTo(x + r * 0.3, y + r * 0.5, x + r * 0.9, y - r * 0.4); c.stroke(); } else if (m === 'scared' || m === 'nervous') { for (let i = 0; i < 5; i++) c.lineTo(x + (i - 2) * r * 0.4, y + (i % 2 ? 1 : -1) * r * 0.2); c.stroke(); } else if (!shut) { c.moveTo(x - r * 0.5, y); c.lineTo(x + r * 0.5, y); c.stroke(); }
  }

  drawBowler() {
    const { c, strip: S } = this; if (!this.actor) return;
    const im = pic(poster(this.actor)), mood = this.phase === 'emote' ? pic(portrait(this.actor, this.happy ? 'happy' : 'sad')) : null, H = Math.min(this.h * 0.27, 230), [x0, y0] = this.top(this.standX, 0);
    let x = x0 - 0.2 * this.kx, y = y0 + H * 0.36; const a = this.at;
    let rot = 0;
    if (this.phase === 'throw') { const u = Math.min(1, a / (RELEASE * 0.6)); y += (1 - u) * 26; rot = Math.sin(u * Math.PI * 2) * 0.12; }
    if (this.phase === 'emote' && this.happy) y -= Math.abs(Math.sin(a * 7)) * 24; else y += Math.sin(this.t * 2) * 2;
    this.bowlerAt = [x, y - H * 0.9];
    c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = '#0005'; c.beginPath(); c.ellipse(0, 4, H * 0.24, H * 0.05, 0, 0, 7); c.fill();
    if (im) { const w = (im.naturalWidth / im.naturalHeight) * H; c.drawImage(im, -w / 2, -H, w, H); } c.restore();
    if (mood) c.drawImage(mood, x - H * 0.32, y - H * 1.02, H * 0.64, H * 0.64);
    if (this.inHand && this.phase !== 'emote') this.drawBall(x0, y0 - (this.phase === 'throw' ? 0 : 4), this.r * this.kx * 1.15, 0.4);
  }
}
export const lookOf = (id) => ({ ...LOOK[id], name: ALLEYS[id].name });
