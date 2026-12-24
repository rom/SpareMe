// Physical dimensions of the lane, the pins and the balls, in metres and
// kilograms. Coordinates: the foul line is z = 0, the ball rolls towards
// -z, x points right as the bowler sees it, y is up and the lane is y = 0.

import { N_ } from '../i18n-core.js';

export const LANE = {
  half: 0.527, // half the lane width (41.5 in)
  gutter: 0.235,
  gutterDepth: 0.13,
  headPin: -18.29, // the 1-pin (60 ft)
  tail: -19.2, // end of the pin deck
  pitEnd: -20.6,
  approach: 4.6,
};

const IN = 0.0254;
const scaleProfile = (list) => list.map(([y, d]) => [y * IN, (d / 2) * IN]);

// Profiles are [height, radius] pairs. The ten-pin one is the USBC template.
export const PINS = {
  tenpin: {
    mass: 1.53, com: 0.147, neck: 10 * IN,
    profile: scaleProfile([[0, 2.03], [0.4, 2.3], [0.75, 2.4], [2.25, 2.83], [3.375, 3.9], [4.5, 4.766], [5.875, 4.563], [7.25, 3.703], [8.625, 2.472],
      [9.375, 1.965], [10, 1.797], [10.875, 1.87], [11.75, 2.094], [12.625, 2.406], [13.5, 2.547], [14.3, 2.25], [14.75, 1.6], [15, 0]]),
    stripes: [[10.1, 10.5], [11.0, 11.4]].map((s) => s.map((v) => v * IN)), face: 0.332, faceR: 0.0318,
  },
  ninepin: {
    mass: 1.75, com: 0.17, neck: 0.29,
    profile: [[0, 0.029], [0.02, 0.031], [0.08, 0.042], [0.14, 0.05], [0.18, 0.05], [0.22, 0.043], [0.26, 0.029], [0.29, 0.0235], [0.315, 0.025],
      [0.345, 0.032], [0.37, 0.0335], [0.39, 0.026], [0.398, 0.014], [0.4, 0]],
    stripes: [[0.283, 0.297]], face: 0.358, faceR: 0.033,
  },
  duckpin: {
    mass: 0.68, com: 0.092, neck: 0.155,
    profile: [[0, 0.018], [0.01, 0.022], [0.04, 0.036], [0.075, 0.051], [0.095, 0.0525], [0.115, 0.046], [0.14, 0.031], [0.155, 0.0255], [0.175, 0.0265],
      [0.2, 0.031], [0.218, 0.0295], [0.232, 0.019], [0.238, 0]],
    stripes: [[0.147, 0.161]], face: 0.2, faceR: 0.031,
  },
  candlepin: {
    mass: 1.11, com: 0.2, neck: 0.36,
    profile: [[0, 0.022], [0.008, 0.024], [0.06, 0.029], [0.13, 0.0345], [0.2, 0.0373], [0.27, 0.0345], [0.34, 0.029], [0.392, 0.024], [0.4, 0.021], [0.4001, 0]],
    stripes: [[0.12, 0.13], [0.27, 0.28]], face: 0.335, faceR: 0.0295,
  },
  fivepin: {
    mass: 0.62, com: 0.125, neck: 0.215,
    profile: [[0, 0.024], [0.01, 0.028], [0.05, 0.038], [0.095, 0.05], [0.12, 0.0525], [0.145, 0.049], [0.18, 0.034], [0.21, 0.024], [0.235, 0.0245],
      [0.265, 0.03], [0.288, 0.0305], [0.307, 0.022], [0.3175, 0]],
    stripes: [[0.108, 0.132]], face: 0.27, faceR: 0.0305,
  },
};

export const BALLS = {
  tenpin: { r: 0.1085, mass: 7.2, vMin: 5.2, vMax: 11 },
  ninepin: { r: 0.08, mass: 2.85, vMin: 5.5, vMax: 12 },
  duckpin: { r: 0.0635, mass: 1.75, vMin: 6, vMax: 13 },
  candlepin: { r: 0.0572, mass: 1.12, vMin: 6.5, vMax: 14 },
  fivepin: { r: 0.0625, mass: 1.6, vMin: 6, vMax: 13 },
};

const row = (z, xs) => xs.map((x) => [x, z]);
const D = 0.3048; // pin spacing
const R = D * Math.sqrt(3) / 2; // row spacing

// Racks list [x, z] with z relative to the head pin, negative = further away.
export const RACKS = {
  tenpin: [...row(0, [0]), ...row(-R, [-D / 2, D / 2]), ...row(-2 * R, [-D, 0, D]), ...row(-3 * R, [-1.5 * D, -D / 2, D / 2, 1.5 * D])],
  // a diamond standing on its point
  ninepin: [...row(0, [0]), ...row(-0.22, [-0.19, 0.19]), ...row(-0.44, [-0.38, 0, 0.38]), ...row(-0.66, [-0.19, 0.19]), ...row(-0.88 + 0.03, [0])],
  // Canadian five-pin, a V with the headpin in front: 2 3 5 3 2
  fivepin: [[-0.44, -0.52], [-0.22, -0.26], [0, 0], [0.22, -0.26], [0.44, -0.52]],
};
/** Points per pin in five-pin, by index. */
export const FIVE_VALUES = [2, 3, 5, 3, 2];

// ---------------------------------------------------------------------------
// Oil. amount(u, v): u = -1..1 across the lane, v = 0..1 foul line to pins.

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const OILS = {
  house: { name: N_('House pattern'), text: N_('Oily in the middle, dry at the sides. Friendly: miss wide and the ball hooks back.'), amount: (u, v) => (1 - sm(0.55, 0.72, v)) * (1 - 0.75 * sm(0.45, 0.8, Math.abs(u))) },
  short: { name: N_('Short oil'), text: N_('Hooks early. Throw hard or play wide.'), amount: (u, v) => (1 - sm(0.38, 0.48, v)) * (1 - 0.3 * sm(0.6, 0.95, Math.abs(u))) },
  long: { name: N_('Long oil'), text: N_('The ball skids almost to the pins. Aim straight.'), amount: (u, v) => (1 - sm(0.74, 0.84, v)) * (1 - 0.35 * sm(0.6, 0.95, Math.abs(u))) },
  flat: { name: N_('Sport pattern'), text: N_('The same oil everywhere, so nothing forgives a poor aim.'), amount: (u, v) => 0.85 * (1 - sm(0.62, 0.66, v)) },
  dry: { name: N_('Dry lane'), text: N_('Hardly any oil. Everything hooks, at once.'), amount: (u, v) => 0.22 * (1 - sm(0.3, 0.5, v)) },
  flood: { name: N_('Flood'), text: N_('Somebody dropped the oil can.'), amount: (u, v) => 1 - 0.8 * sm(0.88, 0.95, v) },
  left: { name: N_('Half and half'), text: N_('Oil on the left, none on the right.'), amount: (u, v) => (1 - sm(0.6, 0.75, v)) * sm(0.35, -0.35, u) },
  zigzag: { name: N_('Zigzag'), text: N_('Oil in slanting stripes. The Kingpin drew it himself.'), amount: (u, v) => (1 - sm(0.8, 0.9, v)) * (Math.sin(v * 22) * u > -0.12 ? 1 : 0.1) },
  islands: { name: N_('Islands'), text: N_('Puddles of oil here and there.'), amount: (u, v) => (1 - sm(0.85, 0.95, v)) * sm(-0.1, 0.5, Math.sin(v * 19 + 1) * Math.cos(u * 4.2)) },
};
export const MU_OIL = 0.035;
export const MU_DRY = 0.21;
