// Searches a solution for every trick level with the real physics.
//   node tools/solve.mjs [from] [to] [tries]     exits 1 if one is unsolved
import R from '../web/vendor/rapier.js';
import { LEVELS } from '../web/js/core/levels.js';
import { makeLane } from '../web/js/core/lane.js';
import { RULES } from '../web/js/core/rules.js';
import { rng } from '../web/js/core/rng.js';

const warn = console.warn; console.warn = () => {};
await R.init(); console.warn = warn;
const [from = 1, to = 40, tries = 60] = process.argv.slice(2).map(Number);
let bad = 0;
for (const l of LEVELS.slice(from - 1, to)) {
  if (l.goal === 'boss') continue;
  const rand = rng(l.id * 77);
  const t0 = Date.now();
  // the pins still standing are carried over from throw to throw
  const run = (pins, s) => {
    const { sim } = makeLane(R, { alley: l.alley, rules: RULES.tenpin, level: { ...l, pins }, seed: 5 });
    sim.time = s.wait; // movers and tilt are where they are after waiting
    const n = sim.play(s).knocked.length;
    sim.sweep();
    const next = sim.pins.filter((p) => !p.down).map((p) => ({ ...p.d, x: p.rest.x, z: p.rest.z + 18.29, trait: p.d.trait === 'hands' ? null : p.d.trait }));
    const lost = sim.pins.some((p) => p.special === 'friend' && p.down);
    sim.dispose();
    const targets = next.filter((p) => p.special !== 'friend').length;
    const gold = next.filter((p) => p.special === 'gold').length;
    return { n, next, lost, targets, gold };
  };
  let pins = l.pins, felled = 0, solved = false, k = 0;
  for (; k < l.balls && !solved; k++) {
    let best = null;
    for (let n = 0; n < tries && !solved; n++) {
      const s = { x: rand.range(-0.4, 0.4), angle: rand.range(-0.035, 0.035), power: rand.range(0.25, 1), spin: rand() < 0.4 ? 0 : rand.range(-0.9, 0.9), wait: rand.range(0, 8) };
      const r = run(pins, s);
      r.value = r.lost ? -99 : l.goal === 'gold' ? -r.gold * 10 + r.n : r.n;
      solved = !r.lost && (l.goal === 'count' ? felled + r.n >= l.n : l.goal === 'gold' ? r.gold === 0 : r.targets === 0);
      if (!best || r.value > best.value || solved) best = r;
    }
    if (best.lost) break;
    pins = best.next;
    felled += best.n;
  }
  console.log(`${solved ? 'ok  ' : 'FAIL'} ${String(l.id).padStart(2)} ${l.title.padEnd(26)} ${k}/${l.balls} throws  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  if (!solved) bad++;
}
process.exit(bad ? 1 : 0);
