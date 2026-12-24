// The forty solo levels: eight venues with four trick levels and a boss each.
//
// goal:  clear  knock down everything within `balls` throws
//        count  at least `n` pins in total
//        gold   only the golden pins matter
//        guard  clear everything except the friendly pins
//        boss   beat the rival over `frames` frames of `rules`
// stars: clear/gold/guard: [throws for 3 stars, for 2]; count: [pins for 3, for 2]
// Obstacles and zones use lane coordinates (metres), pins are relative to
// the head pin. tools/solve.mjs proves that every level can be done.

import { N_ } from '../i18n-core.js';
import { RACKS } from './specs.js';

const T = RACKS.tenpin;
/** Pins of the standard rack by their numbers, 1-10. */
const P = (...nums) => nums.map((n) => ({ x: T[n - 1][0], z: T[n - 1][1] }));
const all = () => P(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
const as = (list, o) => list.map((p) => ({ ...p, ...o }));
const block = (x, z, w, d = 0.12, h = 0.3, skin = 'crate') => ({ type: 'block', x, z, w, d, h, skin });
const mover = (x, z, w, amp, period, phase = 0, skin = 'crate') => ({ type: 'mover', x, z, w, d: 0.14, h: 0.28, amp, period, phase, skin });
const bump = (x, z, r = 0.09) => ({ type: 'bumper', x, z, r });

const L = (alley, title, hint, o) => ({ alley, title, hint, pin: 'tenpin', ...o });
const boss = (alley, title, rival, rules, frames, hint) => ({ alley, title, hint, goal: 'boss', rival, rules, frames });

export const LEVELS = [
  // --- Bosse's Bowl-O-Rama
  L('classic', N_('Warm-up'), N_('Swipe towards the pins, or press the button three times. Knock down five or more.'), { goal: 'count', n: 5, balls: 2, pins: all(), stars: [10, 8] }),
  L('classic', N_('Spare me!'), N_('Three pins on the left. Step sideways before you throw.'), { goal: 'clear', balls: 3, pins: P(2, 4, 5), stars: [1, 2] }),
  L('classic', N_('Baby split'), N_('Squeeze the ball between the two pins: it touches both.'), { goal: 'clear', balls: 4, pins: P(3, 10), stars: [1, 2] }),
  L('classic', N_('The detour'), N_('Somebody parked a crate in the way. Spin bends the ball around it.'), { goal: 'clear', balls: 4, pins: P(1, 2, 3, 5), obstacles: [block(0, -7, 0.24)], stars: [1, 2] }),
  boss('classic', N_('The diva'), 'flamingo', 'cup', 3, N_('Dolores hooks the ball like a boomerang. Beat her over three frames.')),
  // --- S/S Gutterball
  L('ship', N_('Sea legs'), N_('Throw when the deck is level, or let the roll steer for you.'), { goal: 'count', n: 7, balls: 2, pins: all(), stars: [10, 9] }),
  L('ship', N_('Loose cargo'), N_('The crates leave a lane in the middle.'), { goal: 'clear', balls: 4, pins: P(5, 8, 9), obstacles: [block(-0.33, -8, 0.3), block(0.33, -8, 0.3), block(-0.36, -12, 0.26), block(0.36, -12, 0.26)], stars: [1, 2] }),
  L('ship', N_('Man overboard'), N_('Two pins far apart. One ball each will do.'), { goal: 'clear', balls: 5, pins: P(4, 6), stars: [2, 3] }),
  L('ship', N_('Save the first mate'), N_('Clear the deck, but leave the pin with the life jacket standing.'), { goal: 'guard', balls: 5, pins: [...P(4, 7), { x: 0.1, z: -0.1, special: 'friend' }, ...P(6, 10)], stars: [2, 3] }),
  boss('ship', N_('The captain'), 'walrus', 'ninepin', 10, N_('Nine-pin on a rolling ship: five throws into the full diamond, then five to clear it.')),
  // --- Frostbite Rink
  L('ice', N_('Domino day'), N_('On ice, pins slide into each other. Hit the first one straight.'), { goal: 'clear', balls: 3, pins: [0, -0.18, -0.36, -0.54, -0.72].map((z) => ({ x: 0, z })), stars: [1, 2] }),
  L('ice', N_('Curling'), N_('Only the golden pin counts. Its friends are in the way.'), { goal: 'gold', balls: 4, pins: [...P(1, 2, 3), { x: 0, z: -0.6, special: 'gold' }], stars: [1, 2] }),
  L('ice', N_('The snake eyes'), N_('The 7-10 split. On wood it is hopeless, on ice merely ridiculous.'), { goal: 'clear', balls: 5, pins: P(7, 10), stars: [2, 3] }),
  L('ice', N_('Penguin crossing'), N_('Wait for the gap between the ice blocks.'), { goal: 'clear', balls: 4, pins: P(1, 2, 3, 4, 5, 6), obstacles: [mover(0, -7, 0.18, 0.4, 5, 0, 'ice'), mover(0, -12, 0.18, 0.4, 5, 0.25, 'ice')], stars: [2, 3] }),
  boss('ice', N_('Black tie'), 'penguin', 'candlepin', 3, N_('Candlepin: three tiny balls per frame, and fallen pins stay where they fall.')),
  // --- Tranquility Lanes
  L('moon', N_('One small step'), N_('Take the ramp and fly over the wall. Easy does it: with too much power you leave the building.'), { goal: 'count', n: 4, balls: 3, pins: all(), obstacles: [{ type: 'ramp', x: 0, z: -6, w: 0.8, d: 1.3, h: 0.12 }, block(0, -7.5, 1.04, 0.1, 0.16, 'rock')], stars: [9, 7] }),
  L('moon', N_('Wormhole'), N_('What goes in on the left comes out on the right.'), { goal: 'clear', balls: 4, pins: P(6, 9, 10), obstacles: [{ type: 'portal', x: -0.25, z: -9, r: 0.2, toX: 0.3, toZ: -13 }, block(0.25, -11, 0.54, 0.14, 0.4, 'rock')], stars: [1, 2] }),
  L('moon', N_('Crater field'), N_('Rubber craters. Bounce with them, not against them.'), { goal: 'clear', balls: 5, pins: P(1, 2, 3, 5), obstacles: [bump(-0.3, -7, 0.08), bump(0.3, -9, 0.08), bump(-0.34, -12, 0.08), bump(0.02, -5.5, 0.05)], stars: [2, 3] }),
  L('moon', N_('Big four'), N_('4-6-7-10. The split that made grown animals cry.'), { goal: 'clear', balls: 5, pins: P(4, 6, 7, 10), stars: [2, 3] }),
  boss('moon', N_('Lunar commander'), 'frog', 'cup', 3, N_('Major Grodd is used to pins that fly. Get used to it quickly.')),
  // --- Ragnar's Longhouse
  L('viking', N_('Shield wall'), N_('There is a gap in every shield wall. This one is off centre.'), { goal: 'clear', balls: 4, pins: P(1, 2, 3, 5), obstacles: [block(-0.3, -9, 0.44, 0.08, 0.3, 'shield'), block(0.42, -9, 0.2, 0.08, 0.3, 'shield')], stars: [1, 2] }),
  L('viking', N_('The axe'), N_('It turns. You wait. Then you do not wait.'), { goal: 'clear', balls: 5, pins: P(1, 3, 6, 10), obstacles: [{ type: 'spinner', x: 0, z: -9.5, w: 0.5, speed: 1.5 }], stars: [1, 2] }),
  L('viking', N_('Hand in hand'), N_('They hold hands. Take one and the rest will follow. More or less.'), { goal: 'clear', balls: 3, pins: [-0.42, -0.25, -0.08, 0.08, 0.25, 0.42].map((x, i) => ({ x, z: -0.3, trait: 'hands', mate: i ^ 1 })), stars: [1, 2] }),
  L('viking', N_('Longship launch'), N_('The runes speed up the ball. The golden pin hides behind the king’s guard.'), { goal: 'gold', balls: 4, pins: [...as(P(2, 3), { mass: 1.8 }), { x: 0, z: -0.62, special: 'gold' }, ...P(7, 10)], obstacles: [block(-0.38, -12, 0.24, 0.1, 0.3, 'shield'), block(0.38, -12, 0.24, 0.1, 0.3, 'shield')], zones: [{ kind: 'boost', x: 0, z: -6, w: 0.4, d: 1.6, az: -9 }], stars: [1, 2] }),
  boss('viking', N_('Berserker'), 'bear', 'notap', 3, N_('Björn throws very hard and rarely straight. Nine pins count as a strike.')),
  // --- Sushi Bar Kegelzushi
  L('sushi', N_('Rush hour'), N_('Each belt carries the ball sideways. Aim for where it will end up.'), { goal: 'count', n: 7, balls: 2, pins: all(), stars: [10, 9] }),
  L('sushi', N_('Wasabi'), N_('The green patch grips like nothing else. Avoid it, or use it to turn.'), { goal: 'clear', balls: 4, pins: P(3, 5, 6), zones: [{ kind: 'wasabi', x: 0.02, z: -10, w: 0.5, d: 2, mu: 0.7 }], stars: [1, 2] }),
  L('sushi', N_('Order up'), N_('Plates on the move. The chef will not stop for you.'), { goal: 'clear', balls: 5, pins: P(1, 2, 3, 4, 5, 6), obstacles: [mover(0, -5, 0.2, 0.4, 5, 0, 'plate'), mover(0, -11, 0.2, 0.4, 5, 0.3, 'plate')], stars: [2, 3] }),
  L('sushi', N_('Greek church'), N_('4-6-7-9-10: three towers on one side, two on the other. Say a prayer.'), { goal: 'clear', balls: 5, pins: P(4, 6, 7, 9, 10), stars: [2, 3] }),
  boss('sushi', N_('The blade'), 'redpanda', 'duckpin', 3, N_('Duckpin, three balls per frame. Mochi slices from both sides.')),
  // --- Haunted Manor
  L('haunted', N_('Draughty'), N_('The candles show where the ghost is blowing. Aim against it.'), { goal: 'clear', balls: 4, pins: all(), stars: [2, 3] }),
  L('haunted', N_('Scaredy pins'), N_('They duck, they run, they faint. Keep throwing.'), { goal: 'clear', balls: 6, pins: P(1, 2, 3, 5, 8, 9).map((p, i) => ({ ...p, trait: ['duck', 'run', 'faint', 'duck', 'run', 'faint'][i] })), stars: [3, 4] }),
  L('haunted', N_('Do not wake grandpa'), N_('Two sleeping ghosts must stay up. Everything else must go.'), { goal: 'guard', balls: 5, pins: [...P(7, 10), { x: 0.08, z: 0, special: 'friend' }, { x: -0.08, z: -0.55, special: 'friend' }, ...P(4)], stars: [2, 3] }),
  L('haunted', N_('Through the wall'), N_('One mirror leads to another. Trust them.'), { goal: 'clear', balls: 5, pins: P(1, 2, 3, 5), obstacles: [{ type: 'portal', x: 0.28, z: -6, r: 0.2, toX: -0.3, toZ: -9.4 }, block(0, -8.2, 1.04, 0.12, 0.5, 'tomb'), { type: 'portal', x: -0.3, z: -12, r: 0.22, toX: 0.02, toZ: -14.6 }, block(0, -13.6, 1.04, 0.12, 0.5, 'tomb')], stars: [1, 2] }),
  boss('haunted', N_('Toil and trouble'), 'goat', 'lowball', 3, N_('Low-ball: the fewest pins win, but hitting nothing costs ten.')),
  // --- The Kingpin's Palace
  L('palace', N_('Royal guard'), N_('Past the turnstile, between the pillars, into the throne room.'), { goal: 'clear', balls: 5, pins: P(1, 2, 3, 5), obstacles: [{ type: 'spinner', x: 0, z: -7, w: 0.34, speed: -1.8 }, bump(-0.43, -12, 0.07), bump(0.43, -12, 0.07)], stars: [2, 3] }),
  L('palace', N_('Crown jewels'), N_('Three golden pins, spread out as only a king would.'), { goal: 'gold', balls: 5, pins: [...P(2, 3), { x: -0.44, z: -0.75, special: 'gold' }, { x: 0.44, z: -0.75, special: 'gold' }, { x: 0, z: -0.62, special: 'gold' }], stars: [2, 3] }),
  L('palace', N_('Missan’s favourite spot'), N_('The palace cat has right of way. Always.'), { goal: 'clear', balls: 5, pins: P(7, 8, 10), obstacles: [{ type: 'cat', x: 0, z: -10, amp: 0.4, period: 8 }], stars: [2, 3] }),
  L('palace', N_('The gauntlet'), N_('Everything you have learned, one after the other.'), { goal: 'clear', balls: 7, pins: P(1, 2, 3, 4, 5, 6), obstacles: [mover(0, -5, 0.14, 0.44, 5, 0, 'gold'), block(-0.44, -8.5, 0.16, 0.12, 0.3, 'gold'), block(0.44, -8.5, 0.16, 0.12, 0.3, 'gold'), { type: 'spinner', x: 0, z: -12, w: 0.24, speed: 1.3 }], zones: [{ kind: 'boost', x: 0, z: -15, w: 0.5, d: 1.2, az: -8 }], stars: [3, 4] }),
  boss('palace', N_('The Kingpin'), 'lion', 'tenpin', 5, N_('Five frames against Leopold himself. He has not lost since he bought the league.')),
].map((l, i) => ({ ...l, id: i + 1 }));

/** Stars for a finished trick level. value: throws used, or pins (count). */
export function levelStars(l, value) {
  if (l.goal === 'count') return value >= l.stars[0] ? 3 : value >= l.stars[1] ? 2 : value >= l.n ? 1 : 0;
  return value <= l.stars[0] ? 3 : value <= l.stars[1] ? 2 : 1;
}
/** Stars for a boss: by the margin of the victory. */
export function bossStars(win, mine, theirs) {
  if (!win) return 0;
  const m = Math.abs(mine - theirs) / Math.max(1, Math.max(mine, theirs));
  return m >= 0.25 ? 3 : m >= 0.1 ? 2 : 1;
}
