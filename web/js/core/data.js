// Difficulties, venues, the cast and the sabotages.

import { N_ } from '../i18n-core.js';

// sweep: speed of the meters; guide: how much of the ball's path the aiming
// line shows; help: how strongly the aim is pulled to the pins; antics: how
// often pins misbehave; skill: the computer players; extra: balls added to
// (or taken from) a solo level.
export const DIFFICULTIES = {
  'super-easy': { id: 'super-easy', name: N_('Super easy'), mult: 0.4, sweep: 0.45, guide: 1, help: 0.75, bumpers: true, antics: 0.12, skill: 0.12, extra: 2 },
  easy: { id: 'easy', name: N_('Easy'), mult: 0.7, sweep: 0.65, guide: 1, help: 0.45, bumpers: false, antics: 0.18, skill: 0.3, extra: 1 },
  normal: { id: 'normal', name: N_('Normal'), mult: 1, sweep: 0.9, guide: 0.8, help: 0.2, bumpers: false, antics: 0.25, skill: 0.5, extra: 0 },
  hard: { id: 'hard', name: N_('Hard'), mult: 1.5, sweep: 1.2, guide: 0.55, help: 0, bumpers: false, antics: 0.32, skill: 0.72, extra: 0 },
  'super-hard': { id: 'super-hard', name: N_('Super hard'), mult: 2, sweep: 1.5, guide: 0.35, help: 0, bumpers: false, antics: 0.4, skill: 0.88, extra: 0 },
  insane: { id: 'insane', name: N_('Insane'), mult: 3, sweep: 1.9, guide: 0.15, help: 0, bumpers: false, antics: 0.5, skill: 0.97, extra: 0 },
};
export const DIFF_LIST = Object.values(DIFFICULTIES);

export const ALLEYS = {
  classic: { id: 'classic', name: N_('Bosse’s Bowl-O-Rama'), quirk: N_('None. Just good old lanes, neon and suspicious nachos.'), env: { oil: 'house' }, boss: 'flamingo', color: '#ff4f7b' },
  ship: { id: 'ship', name: N_('S/S Gutterball'), quirk: N_('The ship rolls. Watch the lantern and time your throw.'), env: { oil: 'house', tilt: { amp: 0.0125, period: 8 } }, boss: 'walrus', color: '#2f8fd8' },
  ice: { id: 'ice', name: N_('Frostbite Rink'), quirk: N_('Hardly any friction: the ball barely hooks and pins slide for ever.'), env: { oil: 'house', slick: 0.4 }, pinFriction: 0.07, boss: 'penguin', color: '#8fe3ff' },
  moon: { id: 'moon', name: N_('Tranquility Lanes'), quirk: N_('One sixth of the gravity. Pins fly, and take their time coming down.'), env: { oil: 'short', gravity: 1.62, slick: 2.2 }, boss: 'frog', color: '#b9a6ff' },
  viking: { id: 'viking', name: N_('Ragnar’s Longhouse'), quirk: N_('A lane worn hollow by a thousand years of mead barrels pulls the ball to the middle.'), env: { oil: 'dry', crown: -0.35 }, boss: 'bear', color: '#e08a2e' },
  sushi: { id: 'sushi', name: N_('Sushi Bar Kegelzushi'), quirk: N_('The lane is a set of conveyor belts. They carry the ball sideways, left and right in turn.'), env: { oil: 'house', belt: { vx: 0.42, bands: 4 } }, boss: 'redpanda', color: '#ff7a59' },
  haunted: { id: 'haunted', name: N_('Haunted Manor'), quirk: N_('A ghost blows across the lane. Look which way the candles lean before you throw.'), env: { oil: 'islands' }, windy: 0.42, boss: 'goat', color: '#7dff9a' },
  palace: { id: 'palace', name: N_('The Kingpin’s Palace'), quirk: N_('Zigzag oil and heavy golden pins. The Kingpin likes it difficult.'), env: { oil: 'zigzag' }, pinMass: 1.25, boss: 'lion', color: '#ffd23f' },
};
export const ALLEY_LIST = Object.values(ALLEYS);

// stats: 1..5. Power raises the top speed, control slows the meters, spin
// raises the hook.
export const CAST = {
  moose: { id: 'moose', name: 'Bosse', title: N_('Moose, owner of the Bowl-O-Rama'), stats: [4, 3, 2], ball: '#1f5fd0', seed: 1,
    bio: N_('Bought a bowling alley because the doors were wide enough for his antlers. They were not.'), line: N_('Mind the antlers. And the chandelier.') },
  raccoon: { id: 'raccoon', name: 'Rolle', title: N_('Raccoon, night manager'), stats: [2, 4, 4], ball: '#6b7280', seed: 2,
    bio: N_('Knows every lane, every shortcut and exactly when the kitchen throws out the pizza.'), line: N_('I never steal frames. Snacks, yes.') },
  duck: { id: 'duck', name: 'Dame Kvack', title: N_('Duck, duckpin purist'), stats: [1, 5, 3], ball: '#ffd23f', seed: 3,
    bio: N_('Insists that duckpin was named after her family. Has a lawyer.'), line: N_('Quack. And I mean that professionally.') },
  hippo: { id: 'hippo', name: 'Ophelia', title: N_('Hippo, opera singer'), stats: [5, 2, 2], ball: '#b03a8c', seed: 4,
    bio: N_('Sings when she strikes. The pins have been known to fall before the ball arrives.'), line: N_('It is not over until I sing.') },
  flamingo: { id: 'flamingo', name: 'Dolores', title: N_('Flamingo, league diva'), stats: [2, 3, 5], ball: '#ff4f9a', seed: 5,
    bio: N_('Bowls on one leg. Says two would be showing off.'), line: N_('Darling, please. Do not embarrass yourself on my lane.') },
  walrus: { id: 'walrus', name: 'Captain Valdemar', title: N_('Walrus, master of the S/S Gutterball'), stats: [5, 3, 1], ball: '#123c6b', seed: 6,
    bio: N_('Forty years at sea and never once found the horizon. Blames the horizon.'), line: N_('She rolls a bit. So do I.') },
  penguin: { id: 'penguin', name: 'Pontus', title: N_('Penguin, always in black tie'), stats: [2, 5, 2], ball: '#111827', seed: 7,
    bio: N_('Slides down the lane after the ball. The rule book is silent on this.'), line: N_('Do try not to slip, old chap.') },
  frog: { id: 'frog', name: 'Major Grodd', title: N_('Frog, lunar lane commander'), stats: [3, 3, 4], ball: '#38b04a', seed: 8,
    bio: N_('One small hop for a frog. One giant split for the league.'), line: N_('In space nobody can hear you gutter.') },
  bear: { id: 'bear', name: 'Björn Ironpaw', title: N_('Bear, part-time viking'), stats: [5, 1, 3], ball: '#7a3b12', seed: 9,
    bio: N_('Plunders on weekdays, bowls at weekends, hibernates through the accounts.'), line: N_('Valhalla has twelve lanes. I counted.') },
  redpanda: { id: 'redpanda', name: 'Mochi', title: N_('Red panda, sushi master'), stats: [2, 4, 5], ball: '#d9431e', seed: 10,
    bio: N_('Slices a ten-pin rack so thinly that you can read the score through it.'), line: N_('Today’s special: your defeat. With ginger.') },
  goat: { id: 'goat', name: 'Morgana', title: N_('Goat, resident witch'), stats: [3, 2, 5], ball: '#5b2a86', seed: 11,
    bio: N_('Ate the score sheets of 1987. Regrets nothing.'), line: N_('I have foreseen your gutter ball.') },
  lion: { id: 'lion', name: 'Leopold the Kingpin', title: N_('Lion, champion of everything'), stats: [4, 5, 5], ball: '#ffb300', seed: 12,
    bio: N_('Undefeated since he bought the league. His mane has its own dressing room.'), line: N_('Kneel. Or at least bend your knees when you release.') },
};
export const CAST_LIST = Object.values(CAST);

export const SABOTAGES = {
  banana: { id: 'banana', name: N_('Banana peel'), text: N_('A slippery peel on the lane sends the ball sideways.'), icon: '🍌' },
  gutter: { id: 'gutter', name: N_('Moved gutter'), text: N_('One gutter creeps into the lane.'), icon: '↔' },
  cat: { id: 'cat', name: N_('Cat on the lane'), text: N_('Missan goes for a stroll. She does not hurry.'), icon: '🐈' },
  soap: { id: 'soap', name: N_('Soap'), text: N_('The whole lane is slippery: forget about hook.'), icon: '🧼' },
  glue: { id: 'glue', name: N_('Spilt cola'), text: N_('A sticky patch grabs every spinning ball.'), icon: '🥤' },
};
export const SAB_LIST = Object.values(SABOTAGES);

/** Turns a sabotage into changes of the lane set-up. */
export function applySabotage(id, setup, rand) {
  const side = rand() < 0.5 ? -1 : 1;
  if (id === 'banana') setup.zones.push({ kind: 'banana', x: side * 0.08, z: -11.5, w: 0.34, d: 0.5, mu: 0.01, ax: side * 9 });
  if (id === 'gutter') setup.insets = { [side < 0 ? 'left' : 'right']: 0.24, z0: -6.5, z1: -13.5 };
  if (id === 'cat') setup.obstacles.push({ type: 'cat', x: 0, z: -11, amp: 0.42, period: 7, phase: rand() });
  if (id === 'soap') setup.slick = 0.12;
  if (id === 'glue') setup.zones.push({ kind: 'cola', x: side * 0.1, z: -10, w: 0.6, d: 1.6, mu: 0.6 });
}
