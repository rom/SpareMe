// The score sheet against web/test/scores.json, which the Go server is
// tested with too, and the solo levels against the server's catalogue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { RULES, Scorer } from '../js/core/rules.js';
import { LEVELS } from '../js/core/levels.js';
import { ALLEYS, CAST } from '../js/core/data.js';

const games = JSON.parse(readFileSync(new URL('scores.json', import.meta.url)));
test('score sheets', () => {
  assert.ok(games.length > 30);
  for (const g of games) {
    const s = new Scorer(RULES[g.rules], g.length);
    for (const [points, cleared] of g.rolls) { assert.equal(s.over, false, g.name); s.add(points, !!cleared); }
    assert.equal(s.over, true, g.name); assert.equal(s.total, g.total, g.name || g.rules);
  }
});
test('forty levels in eight alleys, a boss at the end of each', () => {
  assert.equal(LEVELS.length, 40);
  for (const l of LEVELS) {
    assert.ok(ALLEYS[l.alley], l.title);
    assert.equal(l.goal === 'boss', l.id % 5 === 0, l.title);
    if (l.goal === 'boss') assert.ok(CAST[l.rival] && RULES[l.rules]); else assert.ok(l.balls > 0 && l.pins.length > 0 && l.stars.length === 2, l.title);
  }
});
test('the server knows the same rules and levels', () => { execFileSync('node', [new URL('../../tools/catalog.mjs', import.meta.url).pathname, '--check']); });
