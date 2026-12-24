// Builds the physics set-up of a throw from venue, rules, level,
// difficulty and sabotage. Shared by the game, the tests and the solver.

import { Sim } from './sim.js';
import { Surface } from './ball.js';
import { RACKS } from './specs.js';
import { ALLEYS, applySabotage } from './data.js';
import { rng } from './rng.js';

const TRAITS = ['duck', 'faint', 'run', 'hands', 'faint'];

/** Gives some pins of a rack a personality. */
export function giveTraits(rack, chance, rand, full = true) {
  const out = rack.map((p) => ({ ...p }));
  if (!full) return out;
  for (let i = 1; i < out.length; i++) { // the head pin has a job to do
    if (out[i].trait || out[i].special || rand() > chance) continue;
    const trait = rand.pick(TRAITS);
    if (trait === 'hands') {
      const j = out.findIndex((q, k) => k > i && !q.trait && !q.special && Math.hypot(q.x - out[i].x, q.z - out[i].z) < 0.33);
      if (j < 0) continue;
      out[i].trait = 'hands'; out[i].mate = j;
      out[j].trait = 'hands'; out[j].mate = i;
    } else out[i].trait = trait;
  }
  return out;
}

/**
 * o: { alley, rules, level, difficulty, bumpers, antics, sabotage, seed, oil }
 * Returns { sim, surface, setup }.
 */
export function makeLane(RAPIER, o) {
  const alley = ALLEYS[o.alley];
  const rand = rng(o.seed ?? 1);
  const lv = o.level && o.level.goal !== 'boss' ? o.level : null;
  const setup = { zones: [...(lv?.zones || [])], obstacles: (lv?.obstacles || []).map((x) => ({ ...x })), insets: null, slick: alley.env.slick ?? 1 };
  if (o.sabotage) applySabotage(o.sabotage, setup, rand);
  const wind = alley.windy ? alley.windy * (rand() < 0.5 ? -1 : 1) * rand.range(0.6, 1) : 0;
  const env = { ...alley.env, ...(o.oil ? { oil: o.oil } : {}), zones: setup.zones, slick: setup.slick, wind };
  if (env.tilt) env.tilt = { ...env.tilt, phase: 0 };
  const surface = new Surface(env);
  const pin = lv ? lv.pin : o.rules.pin;
  const base = lv ? lv.pins : RACKS[o.rules.rack].map(([x, z]) => ({ x, z }));
  const rack = () => giveTraits(base.map((p) => ({ ...p, mass: (p.mass || 1) * (alley.pinMass || 1) })), lv ? 0 : o.antics ?? 0, rand);
  const sim = new Sim(RAPIER, { pin, rack: rack(), surface, seed: o.seed, bumpers: o.bumpers, obstacles: setup.obstacles, insets: setup.insets, pinFriction: alley.pinFriction, ballOverride: o.ballOverride });
  return { sim, surface, setup, rack, wind };
}
