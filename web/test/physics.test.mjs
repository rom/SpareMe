// The lane: every ball hits, pins topple, oil and spin do their job.
import test from 'node:test';
import assert from 'node:assert/strict';
import R from '../vendor/rapier.js';
import { makeLane } from '../js/core/lane.js';
import { RULES } from '../js/core/rules.js';
import { BALLS } from '../js/core/specs.js';
import { predict } from '../js/core/ball.js';
import { bowl } from '../../tools/selfplay.mjs';

await R.init();
const lane = (o = {}) => makeLane(R, { alley: 'classic', rules: RULES.tenpin, seed: 1, antics: 0, ...o });
const roll = (l, s) => { l.sim.roll(s); for (let i = 0; i < 4000 && l.sim.state !== 'done'; i++) l.sim.step(1 / 60); assert.equal(l.sim.state, 'done'); return l.sim.result(); };

test('a rack stands still by itself', () => { const l = lane(); for (let i = 0; i < 600; i++) l.sim.step(1 / 60); assert.equal(l.sim.standing().length, 10); l.sim.dispose(); });
test('a straight ball hits with every kind of pin', () => {
  for (const id of ['tenpin', 'ninepin', 'duckpin', 'candlepin', 'fivepin']) { const l = lane({ rules: RULES[id] }); assert.ok(roll(l, { x: 0.02, angle: 0, power: 0.7, spin: 0 }).knocked.length >= 1, id); l.sim.dispose(); }
});
test('the gutter catches a crooked ball', () => { const l = lane(), r = roll(l, { x: 0, angle: 0.07, power: 0.6, spin: 0 }); assert.equal(r.gutter, true); assert.equal(r.knocked.length, 0); l.sim.dispose(); });
test('bumpers keep it out', () => { const l = lane({ bumpers: true }), r = roll(l, { x: 0, angle: 0.07, power: 0.6, spin: 0 }); assert.equal(r.gutter, false); l.sim.dispose(); });
test('spin bends the ball, more on a dry lane', () => {
  const end = (oil, spin) => { const l = lane({ oil }), p = predict({ x: 0, angle: 0, power: 0.55, spin }, BALLS.tenpin, l.surface); l.sim.dispose(); return p.at(-1)[0]; };
  assert.ok(Math.abs(end('house', 0)) < 0.02); assert.ok(end('house', 0.5) * end('house', -0.5) < 0, 'both ways');
  assert.ok(Math.abs(end('dry', 0.25)) > Math.abs(end('long', 0.25)));
});
test('the same throw gives the same result', () => { const go = () => { const l = lane({ seed: 5, antics: 0.4 }), r = roll(l, { x: 0.08, angle: -0.004, power: 0.7, spin: 0.2 }); l.sim.dispose(); return r.knocked.join(); }; assert.equal(go(), go()); });
test('better computer players score more', () => {
  const avg = (skill) => { let s = 0; for (let i = 0; i < 4; i++) s += bowl(RULES.tenpin, 'classic', skill, [3, 3, 3], 100 + i, 5).total; return s / 4; };
  const lo = avg(0.1), hi = avg(0.97); assert.ok(hi > lo + 15, `${lo} < ${hi}`);
});
