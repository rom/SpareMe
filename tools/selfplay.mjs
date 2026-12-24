// The computer bowling against itself: average scores per difficulty.
//   node tools/selfplay.mjs [rules] [alley] [games] [bowler] [skills,...]
import R from '../web/vendor/rapier.js';
import { makeLane } from '../web/js/core/lane.js';
import { RULES, Scorer } from '../web/js/core/rules.js';
import { DIFF_LIST, CAST } from '../web/js/core/data.js';
import { think } from '../web/js/core/ai.js';
import { rng } from '../web/js/core/rng.js';

const [id = 'tenpin', alley = 'classic', games = '3', who = 'raccoon', only] = process.argv.slice(2);
const warn = console.warn; console.warn = () => {}; await R.init(); console.warn = warn;
export function bowl(rules, alleyId, skill, stats, seed, length, antics = 0.25) {
  const rand = rng(seed), sc = new Scorer(rules, length);
  let l = null, strikes = 0;
  while (!sc.over) {
    if (!l || l.fresh) { l?.sim.dispose(); l = makeLane(R, { alley: alleyId, rules, seed: Math.floor(rand() * 1e9), antics }); l.full = true; l.sim.time = rand.range(0, 8); }
    l.fresh = false;
    const up = l.sim.standing().map((i) => ({ ...l.sim.pins[i].rest, value: rules.values?.[i] }));
    const s = think({ pinType: rules.pin, surface: l.surface, pins: up, full: l.full, low: rules.low, skill, stats, rand, t0: l.sim.time, obstacles: l.sim.obstacles });
    const k = l.sim.play(s).knocked; l.sim.sweep({ deadwood: rules.deadwood }); l.full = false;
    const o = sc.add(sc.points(k), l.sim.standing().length === 0);
    if (o.mark === 'strike') strikes++;
    if (o.reset) l.fresh = true;
  }
  l.sim.dispose();
  return { total: sc.total, strikes };
}
if (process.argv[1].endsWith('selfplay.mjs')) for (const d of DIFF_LIST) {
  if (only && !only.split(',').includes(d.id)) continue;
  let t = 0, s = 0; const n = +games, list = [];
  for (let i = 0; i < n; i++) { const r = bowl(RULES[id], alley, d.skill, CAST[who].stats, 100 + i); t += r.total; s += r.strikes; list.push(r.total); }
  console.log(`${id} ${alley} ${d.id.padEnd(11)} ${(t / n).toFixed(0).padStart(4)}  strikes ${(s / n).toFixed(1)}  [${list.join(' ')}]`);
}
