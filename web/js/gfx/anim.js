// Animations as functions of time that fill in a pose, and the player that
// blends between them.

import { neutral, KEYS } from './rig.js';

const { sin, cos, PI, max, min, abs, floor } = Math;
const sm = (a, b, x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
/** Interpolates keyframes [[time, value...], ...] smoothly. */
function key(t, frames) {
  if (t <= frames[0][0]) return frames[0].slice(1);
  for (let i = 1; i < frames.length; i++) {
    if (t <= frames[i][0]) { const a = frames[i - 1], b = frames[i], u = sm(a[0], b[0], t); return a.slice(1).map((v, k) => lerp(v, b[k + 1], u)); }
  }
  return frames.at(-1).slice(1);
}
const hand = (p, c, [x, y, z]) => { p[c + 'x'] = x; p[c + 'y'] = y; p[c + 'z'] = z; };

function breathe(p, t, k = 1) {
  const b = sin(t * 1.9);
  p.srx += -0.02 * b * k;
  p.hy += -0.004 + 0.004 * b * k;
  p.ly += 0.012 * b * k; p.ry += 0.012 * b * k;
  p.ty += 0.25 * sin(t * 1.4) * k; p.tx += 0.08 * sin(t * 0.9) * k;
}
const wander = (p, t) => { p.gx += 0.5 * sin(floor(t / 1.7) * 12.9) * sm(0, 0.12, t % 1.7); p.gy += 0.25 * sin(floor(t / 2.3) * 7.3); };

// --- the delivery --------------------------------------------------------------
/** Seconds from the first step to the release. */
export const RELEASE = 1.62;
export const APPROACH = 3.1; // metres walked
const walkAt = (t) => { // distance walked
  const u = max(0, min(1, t / (RELEASE + 0.12)));
  return APPROACH * (0.35 * u + 0.65 * u * u * (1.55 - 0.55 * u));
};
// left-foot and right-foot landings: [time, distance]
const STEPS = { l: [[-1, 0], [0.62, 0.95], [1.4, 3.05]], r: [[-1, 0], [0.3, 0.42], [1.02, 1.95], [1.9, 2.75]] };
function foot(list, t, len) {
  for (let i = 1; i < list.length; i++) {
    const [ta, da] = list[i - 1], [tb, db] = list[i], start = max(ta + 0.12, tb - len);
    if (t < start) return [da, 0];
    if (t < tb) { const u = (t - start) / (tb - start); return [lerp(da, db, sm(0, 1, u)), sin(u * PI)]; }
  }
  return [list.at(-1)[1], 0];
}

export const CLIPS = {
  idle: (t, p, c) => {
    breathe(p, t); wander(p, t);
    const w = sin(t * 0.55 + c.seed);
    p.hx += 0.035 * w; p.hrz += 0.035 * w; p.srz += -0.05 * w; p.nry += 0.25 * sin(t * 0.37 + c.seed); p.nrz += 0.05 * sin(t * 0.5);
    p.lz = 0.18; p.rz = 0.18;
    if (c.meta.oneLeg) { p.rfy = 0.2; p.rfz = -0.06; p.rfr = 0.5; p.hx += 0.07; p.hrz -= 0.05; p.hy += 0.012; }
  },
  // waiting with the ball in front of the chest
  hold: (t, p, c) => {
    breathe(p, t, 0.8); p.lft = 0.08; p.rft = 0.08;
    hand(p, 'r', [-0.12, -0.42, 0.62]); hand(p, 'l', [-0.05, -0.46, 0.6]);
    p.rpx = 1; p.rpy = -0.8; p.rpz = -0.3; p.lpx = 1; p.lpy = -0.8; p.lpz = -0.3;
    p.rwx = -0.9; p.lwx = -0.7; p.rg = 0.5; p.lg = 0.3;
    p.nrx = 0.05 + 0.03 * sin(t * 0.8); p.lidU = 0.18; p.browT = 0.35; p.browU = -0.2;
    p.hx = 0.02 * sin(t * 1.1); p.srx += 0.05;
  },
  throw: (t, p) => {
    const d = walkAt(t);
    const [l, lu] = foot(STEPS.l, t, 0.5), [r, ru] = foot(STEPS.r, t, 0.46);
    p.lfz = (l - d) * 0.9 / p.k; p.lfy = lu * 0.11; p.lfr = lu * 0.5 - sm(0.1, 0, l - d) * 0;
    p.rfz = (r - d) * 0.9 / p.k; p.rfy = ru * 0.11; p.rfr = ru * 0.5;
    const slide = sm(1.15, 1.6, t);
    // the last lunge: deep left knee, right leg swept behind and across
    p.hy = -0.1 * slide - 0.02 * abs(sin(t * 5.2)) * (1 - slide);
    p.rfx = -0.22 * sm(1.45, 1.95, t); p.rfy += 0.04 * sm(1.5, 1.7, t) ; p.rfr = lerp(p.rfr, 1.0, sm(1.4, 1.9, t)); p.rfz = lerp(p.rfz, -0.55, sm(1.4, 1.9, t));
    p.srx = 0.08 + 0.42 * slide; p.hrx = 0.12 * slide; p.sry = -0.25 * sm(0.5, 1.2, t) + 0.35 * sm(1.35, 1.75, t); p.srz = 0.1 * slide; p.nrx = -0.42 * slide;
    // the pendulum
    const [x, y, z] = key(t, [[0, -0.12, -0.42, 0.62], [0.38, 0.0, -0.45, 0.8], [0.8, 0.16, -0.97, 0.1], [1.22, 0.2, -0.45, -0.86], [1.42, 0.18, -0.88, -0.42], [1.58, 0.13, -0.98, 0.18], [1.8, 0.05, -0.35, 0.92], [2.1, -0.05, 0.55, 0.75]]);
    hand(p, 'r', [x, y, z]);
    p.rpx = 0.6; p.rpy = -0.3; p.rpz = -1; p.rwx = -0.9 * (1 - sm(0.2, 0.7, t)) - 0.35 * sm(1.55, 1.8, t); p.rg = t < RELEASE ? 0.5 : 0.1;
    const [a, b, e] = key(t, [[0, -0.05, -0.46, 0.6], [0.45, 0.2, -0.45, 0.65], [0.95, 0.85, -0.3, 0.15], [1.6, 0.93, 0.05, -0.15], [2.2, 0.8, -0.2, 0.1]]);
    hand(p, 'l', [a, b, e]); p.lg = 0.05; p.lwz = 0.4 * sm(0.6, 1.2, t);
    p.browT = 0.7; p.browU = -0.3; p.lidU = 0.2; p.jaw = 0.25 * sm(1.4, 1.65, t); p.ty = -0.5 * slide; p.tx = -0.4 * slide;
  },
  // after the release: leaning, watching, hoping
  watch: (t, p) => {
    const s = sin(t * 2.2) * min(1, t * 0.4);
    p.hy = -0.03; p.srx = 0.18; p.nrx = -0.18; p.srz = 0.22 * s; p.hrz = 0.08 * s; p.hx = 0.04 * s; p.nrz = 0.2 * s;
    hand(p, 'l', [0.35 + 0.1 * s, -0.4, 0.62]); hand(p, 'r', [0.35 - 0.1 * s, -0.35, 0.65]); p.lg = 0.7; p.rg = 0.7;
    p.lidU = -0.8; p.browU = 0.7; p.pupil = 0.8; p.gy = 0.1; p.lfr = 0.35 * max(0, s); p.rfr = 0.35 * max(0, -s); p.ty = 0.6 * s;
  },
  // celebrations
  jump: (t, p) => {
    const u = (t * 1.5) % 1, j = max(0, sin(u * PI * 1.35 - 0.35)) * (u < 0.85 ? 1 : 0);
    p.up = 0.3 * j; p.hy = -0.12 * (1 - sm(0, 0.2, u)) - 0.1 * sm(0.85, 1, u);
    for (const c of ['l', 'r']) { hand(p, c, [0.4, lerp(0.2, 0.92, j), 0.2]); p[c + 'g'] = 1; p[c + 'fr'] = 0.8 * j; p[c + 'fy'] = 0.05 * j; p[c + 'px'] = 1; p[c + 'py'] = -0.2; p[c + 'pz'] = 0; }
    p.jaw = 0.9; p.browU = 0.9; p.lidL = 0.5; p.nrx = -0.25 * j; p.ear = 0.3 * j; p.tx = -0.6 * j;
  },
  pump: (t, p) => {
    const u = (t * 1.6) % 1, k = sm(0, 0.25, u) - sm(0.45, 0.8, u);
    hand(p, 'r', [0.28, lerp(0.35, -0.25, k), lerp(0.55, 0.45, k)]); p.rg = 1; p.rpx = 0.6; p.rpy = -1; p.rpz = -0.2;
    hand(p, 'l', [0.55, -0.6, -0.05]); p.lg = 1; p.lpx = 1; p.lpy = 0; p.lpz = -0.4;
    p.hy = -0.08 * k; p.sry = 0.3 * k; p.srx = 0.14 * k; p.rfy = 0.12 * (1 - k); p.rfr = 0.3 * (1 - k); p.jaw = 0.55 + 0.35 * k; p.browT = 0.8; p.lidL = 0.4; p.nrx = 0.1 * k; p.tx = 0.3 * k;
  },
  dance: (t, p) => {
    const b = t * 7.2, s = sin(b), c2 = abs(sin(b));
    p.hx = 0.09 * s; p.hrz = -0.16 * s; p.srz = 0.2 * s; p.hy = -0.05 - 0.04 * c2; p.nrz = -0.2 * s; p.hry = 0.25 * sin(b * 0.5);
    hand(p, 'l', [0.55, 0.3 + 0.5 * s, 0.35]); hand(p, 'r', [0.55, 0.3 - 0.5 * s, 0.35]); p.lg = 0.9; p.rg = 0.9;
    p.lpx = 1; p.lpy = -0.8; p.rpx = 1; p.rpy = -0.8; p.lfr = 0.45 * max(0, s); p.rfr = 0.45 * max(0, -s);
    p.jaw = 0.45; p.lidU = 0.35; p.lidL = 0.45; p.browU = 0.5; p.ty = 0.9 * s; p.ear = 0.15 * s;
  },
  spin: (t, p) => {
    const u = min(1, t / 1.1), e = sm(0, 1, u);
    p.yaw = e * PI * 4; p.up = 0.16 * sin(min(1, u) * PI); p.rfy = 0.24 * (1 - sm(0.9, 1.05, t)); p.rfr = 0.6 * (1 - sm(0.9, 1.05, t)); p.rfz = -0.08;
    const k = sm(1.0, 1.35, t);
    hand(p, 'l', [lerp(0.35, 0.8, k), lerp(0.85, 0.35, k), lerp(0.1, 0.35, k)]); hand(p, 'r', [lerp(0.35, 0.8, k), lerp(0.85, 0.35, k), lerp(0.1, 0.35, k)]);
    p.srx = 0.35 * k * (1 - sm(1.9, 2.3, t)); p.nrx = -0.1; p.lidU = 0.3; p.jaw = 0.4 * k; p.browU = 0.6;
  },
  moonwalk: (t, p) => {
    const b = t * 4.2, s = sin(b);
    p.yaw = PI / 2; p.srx = 0.12; p.nrx = 0.18; p.hy = -0.05;
    p.lfz = 0.14 * s; p.rfz = -0.14 * s; p.lfr = 0.7 * max(0, cos(b)); p.rfr = 0.7 * max(0, -cos(b));
    hand(p, 'l', [0.3, -0.85, 0.2 - 0.35 * s]); hand(p, 'r', [-0.05, 0.42, 0.4]); p.rpx = 1; p.rpy = -0.3; p.rpz = 0; p.lidU = 0.45; p.jaw = 0.15; p.browU = 0.3; p.lft = 0; p.rft = 0;
  },
  flex: (t, p) => {
    const s = sin(t * 5), k = sm(0, 0.3, t);
    for (const c of ['l', 'r']) { hand(p, c, [lerp(0.45, 0.5, k), lerp(-0.8, 0.42 + 0.03 * s, k), lerp(0.1, 0.12, k)]); p[c + 'px'] = 1; p[c + 'py'] = -0.15; p[c + 'pz'] = 0; p[c + 'g'] = 1; p[c + 'fx'] = 0.1 * k; }
    p.srx = -0.12; p.hy = -0.05 + 0.012 * s; p.nry = 0.55 * sin(t * 1.4); p.jaw = 0.7; p.browT = 0.6; p.lidL = 0.35; p.nrx = -0.12;
  },
  sing: (t, p) => {
    const v = 0.6 + 0.35 * sin(t * 6.5);
    hand(p, 'r', [0.75, 0.25 + 0.15 * sin(t * 1.6), 0.45]); hand(p, 'l', [-0.12, -0.25, 0.42]); p.lpx = 1; p.lpy = -0.6; p.lpz = 0; p.rg = 0; p.rpx = 0.4; p.rpy = -1; p.rpz = -0.2;
    p.jaw = v; p.nrx = -0.32; p.srx = -0.12; p.srz = 0.08 * sin(t * 1.6); p.lidU = 0.95; p.browU = 1; p.ear = 0.12 * sin(t * 13); p.hx = 0.03 * sin(t * 1.6);
  },
  bow: (t, p) => {
    const k = sm(0.1, 0.6, t) - sm(1.5, 2.1, t);
    p.srx = 0.75 * k; p.hrx = 0.35 * k; p.hz = -0.1 * k; p.nrx = 0.2 * k; hand(p, 'r', [lerp(0.4, -0.18, k), lerp(-0.8, -0.35, k), lerp(0.1, 0.42, k)]); p.rpx = 1; p.rpy = -0.5;
    hand(p, 'l', [lerp(0.4, 0.75, k), lerp(-0.8, -0.1, k), lerp(0.1, -0.5, k)]); p.lidU = 0.2 + 0.6 * k; p.rfz = -0.16 * k; p.rfr = 0.4 * k; p.browU = 0.4; p.jaw = 0.1;
  },
  // disappointments
  slump: (t, p) => {
    const k = sm(0, 0.7, t);
    p.srx = 0.5 * k; p.nrx = 0.5 * k; p.hy = -0.05 * k; hand(p, 'l', [0.2, -0.9, 0.25]); hand(p, 'r', [0.2, -0.9, 0.25]); p.nry = 0.25 * sin(t * 2) * k;
    p.lidU = 0.45 * k; p.browU = 0.4 * k; p.browT = -1.1 * k; p.ear = -0.5 * k; p.tx = 0.5 * k; p.gy = -0.5; p.jaw = 0.12;
  },
  facepalm: (t, p) => {
    const k = sm(0, 0.35, t);
    hand(p, 'r', [lerp(0.4, -0.42, k), lerp(-0.8, 0.42, k), lerp(0.1, 0.55, k)]); p.rpx = 1; p.rpy = -0.9; p.rpz = 0.2; p.rg = 0.15; p.rwx = -0.4;
    p.nrx = 0.32 * k; p.srx = 0.15 * k; p.nry = -0.12 * sin(t * 3) * k; p.lidU = 1 * k; p.browT = -0.9; p.ear = -0.35 * k; hand(p, 'l', [0.3, -0.75, 0.25]); p.lpx = 1;
  },
  stomp: (t, p) => {
    const u = (t * 2.2) % 1, s = floor(t * 2.2) % 2 ? 'l' : 'r', k = sin(u * PI);
    p[s + 'fy'] = 0.16 * k; p.hy = -0.03; for (const c of ['l', 'r']) { hand(p, c, [0.3, -0.72 + 0.12 * k, 0.05]); p[c + 'g'] = 1; p[c + 'px'] = 1; p[c + 'pz'] = -0.4; }
    p.srx = 0.15; p.nry = 0.35 * sin(t * 9); p.jaw = 0.6 + 0.3 * sin(t * 11); p.browT = 1.3; p.browU = -0.5; p.lidL = 0.3; p.ear = -0.3;
  },
  shock: (t, p) => {
    const k = sm(0, 0.18, t);
    for (const c of ['l', 'r']) { hand(p, c, [-0.05 * k + 0.3 * (1 - k), lerp(-0.7, 0.25, k), 0.5]); p[c + 'px'] = 1; p[c + 'py'] = -0.6; p[c + 'pz'] = 0; p[c + 'g'] = 0.1; }
    p.jaw = 1 * k; p.lidU = -1; p.browU = 1.2; p.pupil = 0.55; p.srx = -0.14 * k; p.up = 0.05 * sin(min(1, t * 5) * PI); p.ear = 0.35; p.earW = 0.04 * sin(t * 40);
  },
  // life around the lanes
  talk: (t, p, c) => {
    breathe(p, t);
    const s = sin(t * 2.3), q = sin(t * 3.7 + 1);
    hand(p, 'r', [0.4 + 0.12 * s, -0.25 + 0.2 * q, 0.5]); hand(p, 'l', [0.42, -0.55 + 0.12 * s, 0.35]); p.rg = 0.1; p.rpx = 0.8; p.rpy = -0.8; p.rpz = -0.3; p.lpx = 0.8; p.lpy = -0.6;
    p.jaw = max(0, 0.32 + 0.42 * sin(t * 15) * sin(t * 6.1 + 2) + 0.12 * sin(t * 23)) * (c.mute ? 0 : 1); p.nrx = 0.06 * q; p.nry = 0.14 * sin(t * 1.3); p.nrz = 0.08 * s; p.browU = 0.35 + 0.35 * q; p.srz = 0.03 * s;
  },
  taunt: (t, p, c) => {
    const k = sm(0, 0.3, t), s = sin(t * 7);
    hand(p, 'r', [0.2, lerp(-0.7, 0.05, k), 0.82]); p.rg = 0.55; p.rwx = 0.35 * s; hand(p, 'l', [0.3, -0.52, 0.02]); p.lpx = 1; p.lpz = -0.2; p.lg = 0.8;
    p.srx = -0.1; p.nrz = 0.16; p.nrx = -0.12; p.lidU = 0.42; p.browT = 0.5; p.browU = 0.4; p.jaw = c.mute ? 0.05 : max(0, 0.3 + 0.35 * sin(t * 14)); p.hrz = 0.06; p.hx = 0.05; p.ty = sin(t * 3) * 0.7;
  },
  wave: (t, p) => {
    breathe(p, t); const s = sin(t * 9);
    hand(p, 'r', [0.5 + 0.18 * s, 0.72, 0.2]); p.rpx = 1; p.rpy = -0.4; p.rpz = 0; p.rg = 0; p.rwz = 0.35 * s; p.srz = 0.07; p.nrz = -0.08; p.jaw = 0.45; p.browU = 0.7; p.lidL = 0.3; p.hrz = -0.03;
  },
  clap: (t, p) => {
    const s = max(0, sin(t * 13)) ** 0.7, o = 0.06 + 0.26 * s;
    hand(p, 'l', [-0.42 + o, -0.12, 0.62]); hand(p, 'r', [-0.42 + o, -0.12, 0.62]); p.lpx = 1; p.rpx = 1; p.lpy = -0.7; p.rpy = -0.7; p.lg = 0; p.rg = 0;
    p.hy = -0.02 * s; p.jaw = 0.5; p.browU = 0.6; p.lidL = 0.45; p.srz = 0.06 * sin(t * 3); p.nrz = 0.08 * sin(t * 3);
  },
  walk: (t, p) => {
    const b = t * 7.4, s = sin(b), c = cos(b);
    p.lfz = 0.17 * s; p.lfy = 0.09 * max(0, c); p.lfr = 0.45 * max(0, -s) * max(0, c + 0.4); p.rfz = -0.17 * s; p.rfy = 0.09 * max(0, -c); p.rfr = 0.45 * max(0, s) * max(0, 0.4 - c);
    p.hy = -0.015 - 0.018 * abs(s); p.hrz = 0.06 * c; p.hry = 0.12 * s; p.sry = -0.2 * s; p.srz = -0.05 * c; hand(p, 'l', [0.3, -0.86, -0.38 * s + 0.08]); hand(p, 'r', [0.3, -0.86, 0.38 * s + 0.08]); p.srx = 0.05; p.ty = 0.4 * c; p.nrz = 0.03 * c;
  },
  smug: (t, p) => {
    breathe(p, t); const k = sm(0, 0.4, t);
    hand(p, 'l', [lerp(0.4, -0.35, k), lerp(-0.8, -0.38, k), lerp(0.1, 0.42, k)]); hand(p, 'r', [lerp(0.4, -0.3, k), lerp(-0.8, -0.46, k), lerp(0.1, 0.36, k)]); p.lpx = 1; p.rpx = 1; p.lpy = -0.5; p.rpy = -0.5; p.lpz = 0; p.rpz = 0;
    p.lidU = 0.5; p.browU = 0.45; p.browT = 0.2; p.nrz = 0.12; p.nrx = -0.14; p.srx = -0.07; p.hx = 0.05; p.hrz = 0.05; p.rft = 0.4; p.rfz = 0.07;
  },
};

/** How each animal shows joy and grief. */
export const MOODS = {
  moose: { joy: ['flex', 'jump'], sad: ['facepalm'] }, raccoon: { joy: ['dance', 'pump'], sad: ['slump'] }, duck: { joy: ['jump', 'spin'], sad: ['stomp'] }, hippo: { joy: ['sing', 'spin'], sad: ['shock', 'slump'] },
  flamingo: { joy: ['spin', 'bow'], sad: ['stomp'] }, walrus: { joy: ['pump', 'dance'], sad: ['facepalm'] }, penguin: { joy: ['bow', 'moonwalk'], sad: ['slump'] }, frog: { joy: ['jump', 'moonwalk'], sad: ['shock'] },
  bear: { joy: ['flex', 'pump'], sad: ['stomp'] }, redpanda: { joy: ['bow', 'dance'], sad: ['slump'] }, goat: { joy: ['dance', 'sing'], sad: ['stomp'] }, lion: { joy: ['flex', 'bow'], sad: ['shock', 'facepalm'] },
};

export class Animator {
  constructor(ch, seed = 0) {
    this.ch = ch;
    this.ctx = { seed, meta: ch.meta, mute: false };
    this.clip = 'idle';
    this.t = seed * 1.7;
    this.fade = 0;
    this.pose = neutral();
    this.from = neutral();
    this.look = null; // { x, y } gaze and head turn on top
    this.speed = 1;
  }

  play(name, { fade = 0.28, at = 0, speed = 1, mute = false } = {}) {
    Object.assign(this.from, this.pose);
    this.clip = name;
    this.t = at;
    this.speed = speed;
    this.fade = this.fadeLen = fade;
    this.ctx.mute = mute;
    return this;
  }

  update(dt) {
    this.t += dt * this.speed;
    const p = (this.next ||= neutral());
    Object.assign(p, this.base ||= neutral());
    p.k = this.ch.rig.k || 1;
    CLIPS[this.clip](this.t, p, this.ctx);
    if (this.look) { p.nry += this.look.x * 0.8; p.nrx -= this.look.y * 0.5; p.gx = this.look.x * 0.6; p.gy = this.look.y * 0.6; }
    this.fade = max(0, this.fade - dt);
    const w = this.fade > 0 ? sm(0, 1, 1 - this.fade / this.fadeLen) : 1;
    for (const k of KEYS) this.pose[k] = w < 1 ? lerp(this.from[k], p[k], w) : p[k];
    this.ch.rig.apply(this.pose, dt);
  }
}
export { walkAt };
