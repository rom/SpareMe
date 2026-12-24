// Writes internal/game/catalog.json, what the server knows about rules,
// alleys, difficulties and levels, from the client's own tables.
//   node tools/catalog.mjs          write it
//   node tools/catalog.mjs --check  fail if it is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { RULE_LIST } from '../web/js/core/rules.js';
import { DIFF_LIST, ALLEY_LIST, CAST_LIST, SAB_LIST } from '../web/js/core/data.js';
import { LEVELS } from '../web/js/core/levels.js';

export function catalog() {
  return {
    rules: RULE_LIST.map((r) => ({ id: r.id, name: r.name, balls: r.balls, full: r.full, scoring: r.scoring, notap: r.notap || 0, low: !!r.low, deadwood: !!r.deadwood, lengths: r.lengths })),
    difficulties: DIFF_LIST.map((d) => ({ id: d.id, name: d.name, mult: d.mult, extra: d.extra })),
    alleys: ALLEY_LIST.map((a) => ({ id: a.id, name: a.name })),
    cast: CAST_LIST.map((c) => ({ id: c.id, name: c.name })),
    sabotages: SAB_LIST.map((s) => s.id),
    levels: LEVELS.map((l) => ({ id: l.id, title: l.title, alley: l.alley, goal: l.goal, ...(l.goal === 'boss' ? { rival: l.rival, rules: l.rules, frames: l.frames }
      : { balls: l.balls, need: l.goal === 'count' ? l.n : l.pins.filter((p) => (l.goal === 'gold' ? p.special === 'gold' : p.special !== 'friend')).length, pins: l.pins.length, stars: l.stars }) })),
  };
}
const file = new URL('../internal/game/catalog.json', import.meta.url), text = JSON.stringify(catalog(), null, 1) + '\n';
if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (process.argv.includes('--check')) { if (readFileSync(file, 'utf8') !== text) { console.error('internal/game/catalog.json is out of date: node tools/catalog.mjs'); process.exit(1); } } else writeFileSync(file, text);
}
