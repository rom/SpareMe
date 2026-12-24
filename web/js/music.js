// The house bands. A small sequencer plays a style per alley; the seed
// (one per solo level) picks key, tempo, chords and melody, so every level
// has a tune of its own. All instruments are synthesised.

import { rng } from './core/rng.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], harm: [0, 2, 3, 5, 7, 8, 11], mixo: [0, 2, 4, 5, 7, 9, 10], yo: [0, 2, 5, 7, 9], in: [0, 1, 5, 7, 8] };

// steps: per bar. Drum rows: x hard, o soft, . rest (repeated to fill the bar).
// progs: chord degrees per bar. bass and comp: step patterns.
const STYLES = {
  title: { bpm: 126, steps: 16, swing: 0.16, scale: 'mixo', key: 53, progs: [[0, 0, 3, 3, 0, 0, 4, 3], [0, 3, 0, 4]], kick: 'x...x...x...x...', snare: '....x.......x..o', hat: 'o.x.o.x.o.x.o.x.', bass: 'walk', comp: '..x...x...x..x..', chord: 'organ', lead: 'brass', dens: 0.5, oct: 1 },
  classic: { bpm: 114, steps: 16, swing: 0.04, scale: 'dorian', key: 50, progs: [[0, 0, 3, 3], [0, 6, 3, 4], [0, 3, 6, 4]], kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...xo', bass: 'octave', comp: 'x..x..x.....x...', chord: 'epiano', lead: 'synth', dens: 0.45, oct: 1 },
  ship: { bpm: 104, steps: 12, swing: 0, scale: 'mixo', key: 55, progs: [[0, 0, 6, 4], [0, 3, 0, 4], [0, 6, 3, 4]], kick: 'x.....x.....', snare: '...o.....o..', hat: 'x..o..x..o..', bass: 'oompah6', comp: '..x..x..x..x', chord: 'accordion', lead: 'whistle', dens: 0.7, oct: 1 },
  ice: { bpm: 138, steps: 12, swing: 0, scale: 'lydian', key: 60, progs: [[0, 4, 5, 3], [0, 1, 4, 0], [0, 5, 3, 4]], kick: '', snare: '', hat: 'x...o...o...', bass: 'waltz', comp: '....x...x...', chord: 'pizz', lead: 'celesta', dens: 0.5, oct: 1 },
  moon: { bpm: 92, steps: 16, swing: 0.1, scale: 'lydian', key: 52, progs: [[0, 1, 0, 1], [0, 5, 1, 4], [0, 2, 3, 1]], kick: 'x.........x.....', snare: '....o.......o...', hat: '..o...o...o...o.', bass: 'long', comp: 'arp', chord: 'pad', lead: 'theremin', dens: 0.25, oct: 1 },
  viking: { bpm: 96, steps: 12, swing: 0, scale: 'dorian', key: 50, progs: [[0, 0, 6, 0], [0, 6, 5, 4], [0, 3, 6, 0]], kick: 'x.....x..x..', snare: '..o..o..o..o', hat: '', drum: 'taiko', bass: 'drone', comp: 'x.....x.....', chord: 'horn', lead: 'fiddle', dens: 0.6, oct: 1 },
  sushi: { bpm: 106, steps: 16, swing: 0.08, scale: 'yo', key: 57, progs: [[0, 0, 3, 2], [0, 3, 2, 0], [0, 2, 3, 0]], kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'o.oxo.o.o.oxo.oo', wood: true, bass: 'funk', comp: '..x..x....x..x..', chord: 'pluck', lead: 'koto', dens: 0.55, oct: 1 },
  haunted: { bpm: 122, steps: 12, swing: 0, scale: 'harm', key: 50, progs: [[0, 3, 4, 0], [0, 5, 3, 4], [0, 0, 1, 4]], kick: '', snare: '', hat: '....o...o...', wood: true, bass: 'waltz', comp: '....x...x...', chord: 'organ', lead: 'theremin', dens: 0.4, oct: 1 },
  palace: { bpm: 108, steps: 16, swing: 0, scale: 'major', key: 50, progs: [[0, 4, 5, 2, 3, 0, 3, 4], [0, 3, 4, 0], [0, 5, 1, 4]], kick: 'x.......x.x.....', snare: 'o.ooo.o.o.ooo.oo', hat: '', drum: 'timpani', bass: 'steps', comp: 'x.x.x.x.x.x.x.x.', chord: 'harpsi', lead: 'trumpet', dens: 0.5, oct: 1 },
};

export class Band {
  constructor(ctx, out, room) {
    Object.assign(this, { ctx, out, room });
    this.timer = null; this.live = null;
    const n = ctx.sampleRate; this.noise = ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  play(id, seed = 0, boss = false) {
    const key = id + seed; if (this.live?.key === key) return;
    this.stop();
    const st = STYLES[id] || STYLES.classic, r = rng(seed * 7919 + id.length * 131 + 5), ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5); g.connect(this.out);
    const wet = ctx.createGain(); wet.gain.value = 0.24; g.connect(wet); wet.connect(this.room);
    const song = { key, st, g, r, key0: st.key + r.pick([-2, 0, 0, 2, 3]), bpm: st.bpm * (boss ? 1.1 : 1) * r.range(0.95, 1.05), prog: r.pick(st.progs), step: 0, next: ctx.currentTime + 0.1, bar: 0, boss };
    song.tunes = [this.tune(song), this.tune(song)]; song.form = r.pick([[0, 0, 1, 0], [0, 1, 0, 1], [0, 0, 1, 1]]);
    this.live = song;
    this.timer = setInterval(() => this.pump(), 60); this.pump();
  }
  stop(t = 0.8) {
    clearInterval(this.timer); const s = this.live; this.live = null; if (!s) return;
    const n = this.ctx.currentTime; s.g.gain.cancelScheduledValues(n); s.g.gain.setValueAtTime(s.g.gain.value, n); s.g.gain.linearRampToValueAtTime(0, n + t); setTimeout(() => s.g.disconnect(), t * 1000 + 200);
  }

  /** Two bars of melody as [step, degree, length]: small steps, a rest to breathe, an end on a chord note. */
  tune({ st, r }) {
    const out = [], n = st.steps, len = SCALES[st.scale].length, grid = n === 12 ? [0, 2, 3, 6, 8, 9] : [0, 2, 4, 6, 7, 8, 10, 12, 14];
    let d = r.pick([0, 2, 4]);
    const motif = grid.filter((s) => s === 0 ? r() < 0.8 : r() < st.dens);
    if (motif.length < 2) motif.push(n / 2);
    for (let bar = 0; bar < 2; bar++) for (const [i, s] of motif.entries()) {
      if (bar && i === motif.length - 1 && r() < 0.5) continue;
      d += r.pick([-2, -1, -1, 0, 1, 1, 2]); if (r() < 0.12) d += r.pick([-3, 3]); d = Math.max(-2, Math.min(len + 2, d));
      out.push([bar * n + s, d, ((motif[i + 1] ?? n) - s) * 0.9]);
    }
    return out;
  }

  pump() {
    const s = this.live; if (!s) return;
    const dt = 60 / s.bpm / (s.st.steps === 12 && s.st.bpm > 115 ? 4 : s.st.steps === 12 ? 3 : 4), ctx = this.ctx;
    if (s.next < ctx.currentTime - 0.3) s.next = ctx.currentTime + 0.05; // the tab was asleep
    while (s.next < ctx.currentTime + 0.25) {
      const sw = s.step % 2 ? dt * s.st.swing * 2 : 0;
      this.step(s, s.next + sw, dt);
      s.next += dt; if (++s.step === s.st.steps) { s.step = 0; s.bar++; }
    }
  }

  step(s, t, dt) {
    const { st, r } = s, k = s.step, N = st.steps, deg = s.prog[s.bar % s.prog.length], sc = SCALES[st.scale], L = sc.length;
    const note = (d, base) => { const o = Math.floor(d / L); return base + sc[((d % L) + L) % L] + 12 * o; };
    const on = (row) => (row ? row[k % row.length] : '.'), part = Math.floor(s.bar / 8) % 4, full = s.bar >= 4 || s.boss;
    const hit = (row, fn, a) => { const c = on(row); if (c !== '.') fn.call(this, s.g, t, c === 'x' ? a : a * 0.45); };
    // drums: the first bars leave some out, every fourth bar has a fill
    if (s.bar >= 2) { hit(st.kick, st.drum ? this.taiko : this.kick, 0.8); hit(st.hat, st.wood ? this.wood : this.hat, 0.2); }
    if (full) { hit(st.snare, st.drum === 'timpani' ? this.roll : this.snare, 0.34); if (s.bar % 4 === 3 && k >= N * 0.75 && st.kick) this.tom(s.g, t, 0.3, 190 - (k - N * 0.75) * 26); }
    // bass
    const b0 = s.key0 - 24 + (s.key0 > 55 ? -12 : 0) + 12, root = note(deg, b0), fifth = note(deg + (L === 5 ? 3 : 4), b0), B = (m, len, v = 0.42) => this.bass(s.g, t, m, len * dt, v);
    switch (st.bass) {
      case 'walk': if (k % 4 === 0) B(note(deg + [0, 2, 4, 5][k / 4], b0), 3.5); break;
      case 'octave': if (k % 2 === 0 && k !== 14) B(root + (k % 4 ? 12 : 0), 1.6, 0.36); break;
      case 'oompah6': if (k === 0) B(root, 2.6); if (k === 6) B(fifth, 2.6); break;
      case 'waltz': if (k === 0) B(s.bar % 2 ? fifth : root, 5); break;
      case 'long': if (k === 0) B(root, 13, 0.36); break;
      case 'drone': if (k === 0) this.fiddle(s.g, t, root, 12.4 * dt, 0.11); if (k === 0 || k === 9) B(root, 3); break;
      case 'funk': if ([0, 3, 6, 10, 13].includes(k)) B(k === 6 || k === 13 ? root + 12 : k === 10 ? fifth : root, 1.4); break;
      case 'steps': if (k % 4 === 0) B(note(deg - (k / 4) % 4, b0 + 12) - (k > 8 ? 12 : 0), 3.6); break;
      default: break;
    }
    // chords
    const tri = L === 5 ? [0, 2, 3] : [0, 2, 4], ch = tri.map((d) => { let m = note(deg + d, s.key0); while (m > s.key0 + 14) m -= 12; return m; });
    if (st.chord === 'pad' && k === 0) for (const m of ch) this.pad(s.g, t, m, N * dt * 1.02, 0.07);
    if (st.comp === 'arp') { if (k % 2 === 0) this.celesta(s.g, t, ch[(k / 2) % 3] + 12, dt * 3, 0.05); } else if (on(st.comp) !== '.' && !(st.dens > 0.6 && s.bar < 1)) for (const m of ch) this[st.chord](s.g, t, m, dt * (st.chord === 'horn' ? 5 : 1.8), 0.09);
    // tune: rests in the first four bars and in one part of four
    if (s.bar >= 4 && part !== 3) {
      const tune = s.tunes[s.form[Math.floor(s.bar / 2) % 4]], at = (s.bar % 2) * N + k;
      for (const [p, d, len] of tune) if (p === at) { const near = s.bar % 2 && len > 3 ? deg + tri[r.int(3)] : d + (deg > 3 ? deg - L : deg) * 0.5; this[st.lead](s.g, t, note(Math.round(near), s.key0 + 12 * st.oct), len * dt, 0.15); }
    }
  }

  // --- instruments -------------------------------------------------------------------
  env(out, t, a, peak, d, sus = 0.0001, rel = 0.05, len = d) {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus * peak), t + a + d);
    if (sus > 0.001) { g.gain.setValueAtTime(sus * peak, Math.max(t + a + d, t + len)); g.gain.exponentialRampToValueAtTime(0.0001, Math.max(t + a + d, t + len) + rel); }
    g.connect(out); return g;
  }
  osc(type, f, t, end, dest, det = 0) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det; o.connect(dest); o.start(t); o.stop(end); return o; }
  filt(type, f, q, dest) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }
  nz(t, len, dest, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate; s.connect(dest); s.start(t, Math.random()); s.stop(t + len); return s; }
  vib(o, t, end, rate, cents) { const l = this.ctx.createOscillator(), g = this.ctx.createGain(); l.frequency.value = rate; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(cents, t + 0.25); l.connect(g); g.connect(o.detune); l.start(t); l.stop(end); }

  kick(o, t, v) { const g = this.env(o, t, 0.002, v, 0.26), k = this.osc('sine', 140, t, t + 0.3, g); k.frequency.exponentialRampToValueAtTime(44, t + 0.09); }
  tom(o, t, v, f) { const g = this.env(o, t, 0.002, v, 0.22), k = this.osc('sine', f, t, t + 0.3, g); k.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.18); }
  taiko(o, t, v) { const g = this.env(o, t, 0.002, v * 1.1, 0.5), k = this.osc('sine', 105, t, t + 0.6, g); k.frequency.exponentialRampToValueAtTime(58, t + 0.12); this.nz(t, 0.05, this.filt('lowpass', 900, 0.7, this.env(o, t, 0.001, v * 0.5, 0.05))); }
  snare(o, t, v) { this.nz(t, 0.2, this.filt('highpass', 1300, 0.6, this.env(o, t, 0.001, v, 0.15))); this.osc('triangle', 185, t, t + 0.12, this.env(o, t, 0.001, v * 0.7, 0.08)); }
  roll(o, t, v) { this.nz(t, 0.12, this.filt('bandpass', 2400, 0.8, this.env(o, t, 0.001, v * 0.5, 0.08))); }
  hat(o, t, v) { this.nz(t, 0.07, this.filt('highpass', 7800, 0.7, this.env(o, t, 0.001, v, 0.05))); }
  wood(o, t, v) { this.osc('sine', 1150, t, t + 0.08, this.env(o, t, 0.001, v, 0.05)); this.osc('sine', 1730, t, t + 0.08, this.env(o, t, 0.001, v * 0.5, 0.03)); }
  bass(o, t, m, len, v) { const g = this.env(o, t, 0.008, v, 0.12, 0.6, 0.06, len), f = this.filt('lowpass', 620, 1.5, g), e = t + len + 0.25; f.frequency.setValueAtTime(1300, t); f.frequency.exponentialRampToValueAtTime(360, t + 0.18); this.osc('sawtooth', hz(m), t, e, f); this.osc('sine', hz(m), t, e, g); }
  epiano(o, t, m, len, v) { const g = this.env(o, t, 0.004, v, 0.5, 0.15, 0.08, len), e = t + len + 0.7; this.osc('sine', hz(m), t, e, g); this.osc('triangle', hz(m), t, e, g, 5); this.osc('sine', hz(m) * 4, t, t + 0.12, this.env(o, t, 0.001, v * 0.3, 0.08)); }
  organ(o, t, m, len, v) { const g = this.env(o, t, 0.012, v * 0.6, 0.05, 0.8, 0.05, len), e = t + len + 0.2; for (const [k, a] of [[1, 1], [2, 0.6], [3, 0.35], [4, 0.2]]) { const q = this.ctx.createGain(); q.gain.value = a; q.connect(g); this.osc('sine', hz(m) * k, t, e, q); } }
  accordion(o, t, m, len, v) { const g = this.env(o, t, 0.02, v * 0.42, 0.05, 0.8, 0.05, len), f = this.filt('lowpass', 2600, 0.7, g), e = t + len + 0.2; this.osc('square', hz(m), t, e, f, -7); this.osc('sawtooth', hz(m), t, e, f, 8); }
  pizz(o, t, m, len, v) { const g = this.env(o, t, 0.003, v * 1.3, 0.2), f = this.filt('lowpass', 1500, 1, g); this.osc('sawtooth', hz(m), t, t + 0.25, f); }
  pluck(o, t, m, len, v) { const g = this.env(o, t, 0.002, v * 1.1, 0.28), f = this.filt('lowpass', 3200, 2, g); f.frequency.exponentialRampToValueAtTime(500, t + 0.2); this.osc('triangle', hz(m), t, t + 0.35, f); this.osc('sawtooth', hz(m), t, t + 0.35, f, 4); }
  harpsi(o, t, m, len, v) { const g = this.env(o, t, 0.001, v * 0.6, 0.45), f = this.filt('highpass', 500, 0.7, g); this.osc('sawtooth', hz(m), t, t + 0.5, f); this.osc('square', hz(m + 12), t, t + 0.4, f); }
  horn(o, t, m, len, v) { const g = this.env(o, t, 0.06, v * 0.8, 0.1, 0.8, 0.12, len), f = this.filt('lowpass', 900, 1, g); this.osc('sawtooth', hz(m - 12), t, t + len + 0.4, f, -4); this.osc('sawtooth', hz(m - 12), t, t + len + 0.4, f, 5); }
  pad(o, t, m, len, v) { const g = this.env(o, t, 0.7, v, 0.4, 0.9, 0.9, len), f = this.filt('lowpass', 1100, 0.8, g), e = t + len + 1.3; this.osc('sawtooth', hz(m), t, e, f, -9); this.osc('sawtooth', hz(m), t, e, f, 9); }
  synth(o, t, m, len, v) { const g = this.env(o, t, 0.01, v * 0.7, 0.12, 0.55, 0.08, len), f = this.filt('lowpass', 2300, 3, g), e = t + len + 0.3; f.frequency.setValueAtTime(3600, t); f.frequency.exponentialRampToValueAtTime(1300, t + 0.25); this.osc('sawtooth', hz(m), t, e, f, -6); const q = this.osc('square', hz(m), t, e, f, 6); if (len > 0.3) this.vib(q, t, e, 5.5, 14); }
  brass(o, t, m, len, v) { const g = this.env(o, t, 0.03, v, 0.1, 0.7, 0.07, len), f = this.filt('lowpass', 900, 1.5, g), e = t + len + 0.3; f.frequency.linearRampToValueAtTime(2800, t + 0.06); f.frequency.exponentialRampToValueAtTime(1300, t + 0.3); this.osc('sawtooth', hz(m), t, e, f, -5); this.osc('sawtooth', hz(m), t, e, f, 5); }
  trumpet(o, t, m, len, v) { this.brass(o, t, m, len, v * 0.9); }
  whistle(o, t, m, len, v) { const e = t + len + 0.2, g = this.env(o, t, 0.03, v * 1.1, 0.1, 0.8, 0.07, len), q = this.osc('sine', hz(m + 12), t, e, g); q.frequency.setValueAtTime(hz(m + 11.6), t); q.frequency.exponentialRampToValueAtTime(hz(m + 12), t + 0.05); this.vib(q, t, e, 5.5, 18); this.nz(t, len, this.filt('bandpass', hz(m + 12), 12, this.env(o, t, 0.02, v * 0.3, len))); }
  celesta(o, t, m, len, v) { const g = this.env(o, t, 0.002, v, 0.9); this.osc('sine', hz(m + 12), t, t + 1, g); this.osc('sine', hz(m + 12) * 3.98, t, t + 0.3, this.env(o, t, 0.001, v * 0.35, 0.22)); }
  koto(o, t, m, len, v) { const g = this.env(o, t, 0.001, v * 1.2, 0.7), f = this.filt('lowpass', 4200, 1, g), q = this.osc('sawtooth', hz(m), t, t + 0.8, f); f.frequency.exponentialRampToValueAtTime(700, t + 0.35); q.detune.setValueAtTime(60, t); q.detune.linearRampToValueAtTime(0, t + 0.07); if (len > 0.35) this.vib(q, t + 0.1, t + 0.8, 6, 25); }
  fiddle(o, t, m, len, v) { const e = t + len + 0.25, g = this.env(o, t, 0.05, v * 0.8, 0.1, 0.8, 0.1, len), f = this.filt('peaking', 1600, 1, this.filt('lowpass', 3400, 0.7, g)); f.gain.value = 7; const q = this.osc('sawtooth', hz(m), t, e, f); this.vib(q, t, e, 5.8, 16); this.osc('sawtooth', hz(m - 12), t, e, f, 6); }
  theremin(o, t, m, len, v) { const e = t + len + 0.35, g = this.env(o, t, 0.1, v * 1.1, 0.1, 0.9, 0.2, len), q = this.osc('sine', hz(m), t, e, g); if (this.last) { q.frequency.setValueAtTime(hz(this.last), t); q.frequency.exponentialRampToValueAtTime(hz(m), t + 0.13); } this.last = m; this.vib(q, t, e, 6.2, 34); this.osc('triangle', hz(m), t, e, this.env(o, t, 0.12, v * 0.16, 0.1, 0.9, 0.2, len)); }
}
export const TRACKS = Object.keys(STYLES);
