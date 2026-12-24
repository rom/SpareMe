// Sound effects, the crowd, the animals' voices, and the band's mixer.

import { Band } from './music.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// pitch, spread, throat (formant) and speed of each animal's voice
const VOICES = { moose: [92, 0.2, 480, 6], raccoon: [210, 0.35, 1100, 10], duck: [300, 0.3, 1500, 9], hippo: [120, 0.6, 700, 5], flamingo: [270, 0.5, 1200, 7], walrus: [80, 0.25, 420, 5], penguin: [190, 0.2, 1000, 8], frog: [130, 0.5, 620, 9], bear: [70, 0.2, 380, 5], redpanda: [280, 0.35, 1300, 9], goat: [220, 0.25, 900, 8], lion: [85, 0.3, 520, 5] };

export class Audio {
  constructor() { this.vol = { music: 0.5, sfx: 0.85, muted: false }; this.want = null; }

  /** Browsers allow sound only after a press. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !this.asleep) this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = (this.ctx = new C({ latencyHint: 'interactive' }));
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 6; lim.release.value = 0.2; lim.connect(c.destination);
    this.master = c.createGain(); this.master.connect(lim);
    this.fx = c.createGain(); this.fx.connect(this.master);
    this.mus = c.createGain(); this.ducker = c.createGain(); this.mus.connect(this.ducker); this.ducker.connect(this.master);
    // a hall: decaying noise
    const n = c.sampleRate * 1.8, ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
    this.room = c.createConvolver(); this.room.buffer = ir; this.room.connect(this.master);
    this.send = c.createGain(); this.send.gain.value = 0.3; this.fx.connect(this.send); this.send.connect(this.room);
    this.band = new Band(c, this.mus, this.room);
    this.volumes(this.vol);
    this.rollInit();
    if (this.want) this.band.play(...this.want);
  }
  volumes(v) { this.vol = { ...this.vol, ...v }; if (!this.ctx) return; const m = this.vol.muted ? 0 : 1; this.fx.gain.value = this.vol.sfx ** 1.5 * m * 1.1; this.mus.gain.value = this.vol.music ** 1.5 * 0.62 * m; }
  sleep(on) { this.asleep = on; if (this.ctx) on ? this.ctx.suspend() : this.ctx.resume(); }
  music(id, seed = 0) { this.want = [id, seed, seed > 0 && seed % 5 === 0]; this.band?.play(...this.want); }
  duck(s) { if (!this.ctx) return; const g = this.ducker.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(0.3, t, 0.05); g.setTargetAtTime(1, t + s, 0.5); }

  // --- building blocks ------------------------------------------------------------
  pan(x) { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(x, -0.9, 0.9); p.connect(this.fx); return p; }
  noise(t, len, type, f, q, v, out = this.fx, a = 0.002, rate = 1) { const B = this.band; B.nz(t, len + 0.05, B.filt(type, f, q, B.env(out, t, a, v, len)), rate); }
  tone(type, f0, f1, t, len, v, out = this.fx, a = 0.004) { const B = this.band, o = B.osc(type, f0, t, t + len + 0.05, B.env(out, t, a, v, len)); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len); return o; }

  /** The ball on the lane: rumble that follows its speed. */
  rollInit() {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.band.noise; s.loop = true; s.playbackRate.value = 0.25;
    this.rollF = c.createBiquadFilter(); this.rollF.type = 'lowpass'; this.rollF.frequency.value = 200; this.rollG = c.createGain(); this.rollG.gain.value = 0; this.rollP = c.createStereoPanner();
    s.connect(this.rollF); this.rollF.connect(this.rollG); this.rollG.connect(this.rollP); this.rollP.connect(this.fx); s.start(); this.rollS = s;
  }
  roll(speed, x = 0, gutter = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.rollG.gain.setTargetAtTime(speed * (gutter ? 1.5 : 1), t, 0.05); this.rollF.frequency.setTargetAtTime(gutter ? 700 : 130 + speed * 420, t, 0.05); this.rollS.playbackRate.setTargetAtTime(0.12 + speed * 0.4, t, 0.05); this.rollP.pan.value = clamp(x, -0.8, 0.8);
  }

  /** One wooden knock: three short resonances. */
  clack(t, v, x, k = 1) {
    const out = this.pan(x), f = (820 + Math.random() * 420) * k;
    this.tone('sine', f, f * 0.96, t, 0.09, v * 0.55, out, 0.001); this.tone('sine', f * 2.42, f * 2.3, t, 0.05, v * 0.3, out, 0.001); this.tone('triangle', f * 0.47, f * 0.4, t, 0.12, v * 0.4, out, 0.001);
    this.noise(t, 0.025, 'bandpass', 3400 * k, 0.8, v * 0.7, out, 0.001);
  }

  /** Physics events. slow: speed of time, lowers the pitch. */
  event(e, slow = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = 0.55 + 0.45 * Math.min(1, slow), p = e.power ?? 0.5, x = e.x || 0;
    switch (e.type) {
      case 'impact': this.tone('sine', 150 * k, 42, t, 0.4, 0.9 * p); this.noise(t, 0.35, 'lowpass', 2600 * k, 0.6, 0.9 * p); for (let i = 0; i < 7; i++) this.clack(t + i * 0.022 / k * Math.random() * 2, (0.35 + Math.random() * 0.4) * p, x + Math.random() * 0.8 - 0.4, k); break;
      case 'ballpin': this.clack(t, 0.5 * p + 0.15, x, k * 0.85); break;
      case 'pinpin': case 'pinwall': if ((this.busy = (this.busyT > t ? this.busy : 0) + 1) > 9) return; this.busyT = t + 0.09; this.clack(t, 0.1 + 0.5 * p, x, k * (e.type === 'pinwall' ? 0.7 : 1)); break;
      case 'gutter': this.tone('sine', 120, 60, t, 0.25, 0.7, this.pan(x)); this.noise(t, 0.2, 'lowpass', 900, 0.7, 0.6, this.pan(x)); this.tone('triangle', 330, 110, t + 0.15, 0.6, 0.16); break;
      case 'bumper': this.tone('sine', 190, 420, t, 0.16, 0.5, this.pan(x)); break;
      case 'obstacle': if (e.kind === 'cat') this.meow(t); else if (e.kind === 'bumper') { this.tone('square', 520, 1040, t, 0.13, 0.16); this.tone('sine', 260, 700, t, 0.2, 0.5); } else { this.tone('triangle', 170, 90, t, 0.18, 0.7, this.pan(x)); this.noise(t, 0.08, 'bandpass', 900, 1, 0.6, this.pan(x)); } break;
      case 'portal': this.tone('sine', 220, 1500, t, 0.35, 0.35); this.tone('sine', 1500, 280, t + 0.12, 0.45, 0.25); break;
      case 'ramp': this.tone('sine', 200, 620, t, 0.3, 0.3); break;
      case 'curtain': this.noise(t, 0.3, 'lowpass', 320, 0.7, 0.9 * p); this.tone('sine', 85, 45, t, 0.3, 0.6 * p); break;
      case 'antic': if (e.kind === 'faint') this.tone('sine', 1500, 420, t, 0.45, 0.13); else this.tone('sine', 900, 1700, t, 0.12, 0.13); break;
      case 'stuck': this.tone('triangle', 300, 90, t, 0.7, 0.3); break;
      default: break;
    }
  }
  meow(t) { const B = this.band, g = B.env(this.fx, t, 0.05, 0.32, 0.55), f = B.filt('bandpass', 1300, 3, g), o = B.osc('sawtooth', 520, t, t + 0.65, f); o.frequency.linearRampToValueAtTime(860, t + 0.16); o.frequency.exponentialRampToValueAtTime(430, t + 0.6); f.frequency.linearRampToValueAtTime(2300, t + 0.18); f.frequency.linearRampToValueAtTime(900, t + 0.6); }

  sfx(name) {
    if (!this.ctx) return; const t = this.ctx.currentTime, N = (list, type, len, v, gap) => list.forEach((m, i) => this.tone(type, 440 * 2 ** ((m - 69) / 12), 440 * 2 ** ((m - 69) / 12), t + i * gap, len, v));
    switch (name) {
      case 'click': this.tone('triangle', 620, 420, t, 0.05, 0.22); break;
      case 'hover': this.tone('sine', 880, 880, t, 0.03, 0.05); break;
      case 'step': this.tone('square', 330, 660, t, 0.07, 0.1); this.tone('sine', 660, 990, t, 0.09, 0.2); break;
      case 'drop': this.tone('sine', 130, 55, t, 0.2, 0.8); this.noise(t, 0.09, 'lowpass', 700, 0.8, 0.5); break;
      case 'turn': N([64, 71], 'triangle', 0.16, 0.2, 0.08); break;
      case 'strike': N([60, 64, 67, 72, 76, 79], 'square', 0.22, 0.085, 0.055); N([48, 55, 60], 'sawtooth', 0.8, 0.07, 0.01); [72, 76, 79, 84].forEach((m) => this.tone('sawtooth', 440 * 2 ** ((m - 69) / 12), 440 * 2 ** ((m - 69) / 12), t + 0.36, 0.7, 0.05)); break;
      case 'spare': N([67, 71, 74, 79], 'triangle', 0.25, 0.17, 0.07); break;
      case 'win': N([60, 60, 60, 64, 67, 64, 67, 72], 'square', 0.26, 0.09, 0.13); N([48, 48, 48, 52, 55, 52, 55, 60], 'triangle', 0.26, 0.2, 0.13); break;
      case 'lose': N([64, 63, 62, 61], 'sawtooth', 0.34, 0.09, 0.27); break;
      case 'star': N([76, 83], 'sine', 0.35, 0.2, 0.07); break;
      case 'machine': this.noise(t, 1.5, 'bandpass', 260, 2, 0.35, this.fx, 0.25, 0.5); this.tone('sawtooth', 62, 74, t, 0.8, 0.05, this.fx, 0.2); this.tone('sawtooth', 74, 58, t + 0.8, 0.9, 0.05, this.fx, 0.1); this.noise(t + 0.95, 0.12, 'lowpass', 500, 1, 0.5); break;
      case 'whoosh': this.noise(t, 0.4, 'bandpass', 900, 0.8, 0.4, this.fx, 0.18, 1.4); break;
      case 'sabotage': N([57, 56, 51], 'sawtooth', 0.3, 0.09, 0.14); break;
      case 'squeak': for (let i = 0; i < 3; i++) this.tone('sine', 1150 + Math.random() * 500, 1500 + Math.random() * 700, t + i * 0.09, 0.08, 0.1); break;
      case 'smug': N([79, 76, 79, 84], 'sine', 0.13, 0.14, 0.11); break;
      case 'error': this.tone('square', 190, 140, t, 0.2, 0.1); break;
      default: break;
    }
  }

  /** The crowd: many voices at once from noise and formants. */
  crowd(kind, v = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, B = this.band;
    const vox = (n, f0, f1, len, form, vol, late) => { for (let i = 0; i < n; i++) { const s = t + Math.random() * late, f = f0 * (0.6 + Math.random() * 0.9), g = B.env(this.pan(Math.random() * 1.8 - 0.9), s, 0.12, vol * v, len * (0.7 + Math.random() * 0.5)), q = B.filt('bandpass', form * (0.8 + Math.random() * 0.5), 2, g), o = B.osc('sawtooth', f, s, s + len * 1.3, q); o.frequency.linearRampToValueAtTime(f * (f1 / f0), s + len); B.vib(o, s, s + len * 1.3, 4 + Math.random() * 3, 40); } };
    const claps = (len, n) => { for (let i = 0; i < n; i++) { const u = Math.random(); this.noise(t + u * len, 0.03, 'bandpass', 900 + Math.random() * 1400, 1.2, 0.2 * v * (1 - u * 0.7), this.pan(Math.random() * 1.6 - 0.8), 0.001); } };
    if (kind === 'cheer') { this.noise(t, 3.2, 'bandpass', 1100, 0.5, 0.42 * v, this.fx, 0.25); vox(12, 230, 330, 1.6, 950, 0.085, 0.9); claps(3.4, 110); for (let i = 0; i < 2; i++) { const s = t + 0.5 + i * 0.7; const o = this.tone('sine', 1900, 2900, s, 0.35, 0.07 * v); o.frequency.exponentialRampToValueAtTime(1700, s + 0.5); } }
    if (kind === 'clap') { claps(2, 60); vox(3, 220, 290, 0.8, 900, 0.05, 0.5); }
    if (kind === 'aww') { vox(9, 250, 160, 1.3, 620, 0.09, 0.2); }
    if (kind === 'gasp') { this.noise(t, 0.5, 'bandpass', 1700, 0.7, 0.3 * v, this.fx, 0.15); vox(6, 260, 340, 0.4, 1100, 0.06, 0.08); }
  }

  /** A few syllables of animal. */
  voice(who) {
    if (!this.ctx) return; const [f, sp, form, rate] = VOICES[who] || VOICES.moose, B = this.band, n = 4 + Math.floor(Math.random() * 5); let t = this.ctx.currentTime + 0.05;
    for (let i = 0; i < n; i++) {
      const len = (0.6 + Math.random() * 0.8) / rate, g = B.env(this.fx, t, 0.015, 0.34, len), a = B.filt('bandpass', form * (0.7 + Math.random() * 0.8), 4, g), b = B.filt('bandpass', form * (2 + Math.random()), 6, g), p = f * (1 + (Math.random() - 0.4) * sp) * (i === n - 1 ? 0.85 : 1), o = B.osc('sawtooth', p, t, t + len + 0.05, a); o.connect(b); o.frequency.linearRampToValueAtTime(p * (0.9 + Math.random() * 0.3), t + len);
      if (who === 'goat') B.vib(o, t, t + len, 11, 120); t += len * 0.95 + (Math.random() < 0.2 ? 0.08 : 0);
    }
  }
}
