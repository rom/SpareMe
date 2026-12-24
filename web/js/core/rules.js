// The rule sets and their scoring. The server scores finished games with
// the same rules in Go (internal/game/score.go); tests on both sides use
// web/test/scores.json to keep them in step.

import { N_ } from '../i18n-core.js';

/**
 * scoring: 'bonus'   classic: strike = next two balls, spare = next one
 *          'current' World Bowling: a strike is simply worth 30
 *          'sum'     nine-pin: every pin counts one
 * lengths: selectable number of frames (nine-pin: throws), the first is the default
 */
export const RULES = {
  tenpin: { id: 'tenpin', name: N_('Ten-pin'), pin: 'tenpin', rack: 'tenpin', balls: 2, full: 10, scoring: 'bonus', lengths: [10, 5, 3],
    blurb: N_('The classic: ten frames, two balls each, strikes and spares earn bonuses.') },
  cup: { id: 'cup', name: N_('Cup night'), pin: 'tenpin', rack: 'tenpin', balls: 2, full: 10, scoring: 'bonus', lengths: [3],
    blurb: N_('Three frames and no time to warm up. Made for the Cup.') },
  world: { id: 'world', name: N_('World scoring'), pin: 'tenpin', rack: 'tenpin', balls: 2, full: 10, scoring: 'current', lengths: [10, 5, 3],
    blurb: N_('Ten-pin where a strike is always 30 and a spare is 10 plus your first ball. No waiting for bonuses.') },
  notap: { id: 'notap', name: N_('Nine-pin no-tap'), pin: 'tenpin', rack: 'tenpin', balls: 2, full: 10, scoring: 'bonus', notap: 9, lengths: [10, 5, 3],
    blurb: N_('Ten-pin for optimists: nine pins on the first ball already count as a strike.') },
  ninepin: { id: 'ninepin', name: N_('Nine-pin'), pin: 'ninepin', rack: 'ninepin', balls: 1, full: 9, scoring: 'sum', lengths: [20, 10],
    blurb: N_('European skittles: first half into the full diamond, second half you clear what is left standing.') },
  duckpin: { id: 'duckpin', name: N_('Duckpin'), pin: 'duckpin', rack: 'tenpin', balls: 3, full: 10, scoring: 'bonus', lengths: [10, 5, 3],
    blurb: N_('Short fat pins, a ball without holes and three balls per frame. Nobody has ever bowled a perfect game.') },
  candlepin: { id: 'candlepin', name: N_('Candlepin'), pin: 'candlepin', rack: 'tenpin', balls: 3, full: 10, scoring: 'bonus', deadwood: true, lengths: [10, 5, 3],
    blurb: N_('Tall thin pins and a tiny ball. Fallen pins stay on the lane, so use them.') },
  fivepin: { id: 'fivepin', name: N_('Five-pin'), pin: 'fivepin', rack: 'fivepin', balls: 3, full: 15, values: [2, 3, 5, 3, 2], scoring: 'bonus', lengths: [10, 5, 3],
    blurb: N_('Canada’s own: five pins worth 2, 3, 5, 3 and 2 points, and three balls to get all 15.') },
  lowball: { id: 'lowball', name: N_('Low-ball'), pin: 'tenpin', rack: 'tenpin', balls: 2, full: 10, scoring: 'bonus', low: true, lengths: [10, 5, 3],
    blurb: N_('Fewest pins wins! But a ball that hits nothing counts as ten, so you have to touch them. Gently.') },
};
export const RULE_LIST = Object.values(RULES);

export class Scorer {
  constructor(rules, length) {
    this.rules = rules;
    this.length = length || rules.lengths[0];
    this.frames = [[]]; // points per ball
    this.marks = [[]]; // what the score sheet shows
    this.over = false;
  }

  get frame() { return this.frames.length - 1; }
  get ball() { return this.frames.at(-1).length; }
  get last() { return this.frame === this.length - 1; }

  /** Points of a set of pins. */
  points(pins) { const v = this.rules.values; return v ? pins.reduce((s, i) => s + v[i], 0) : pins.length; }

  /**
   * Records a ball. points: value of the pins it felled, cleared: none left.
   * Returns { points, mark: 'strike'|'spare'|'clear'|'', reset, frameDone, over }.
   */
  add(points, cleared) {
    const r = this.rules, f = this.frames.at(-1), m = this.marks.at(-1);
    let mark = '';
    const raw = points;
    // where does the current rack start inside this frame (last frame only)?
    const rackStart = this.rackStart ?? 0;
    const inRack = f.length - rackStart;
    if (r.low && points === 0) { points = r.full - f.slice(rackStart).reduce((a, b) => a + b, 0); cleared = true; }
    if (r.notap && inRack === 0 && points >= r.notap) { points = r.full; cleared = true; }
    f.push(points);
    if (cleared) mark = inRack === 0 ? 'strike' : inRack === 1 ? 'spare' : 'clear';
    if (r.scoring === 'sum') mark = cleared ? (points === r.full ? 'strike' : 'clear') : '';
    const G = r.low && raw === 0;
    m.push(mark === 'strike' && r.scoring !== 'sum' ? (G ? 'G' : 'X') : mark === 'spare' ? '/' : raw === 0 ? '–' : String(points));

    let reset = false, frameDone = false;
    if (r.scoring === 'sum') {
      frameDone = true;
      const nextClearing = this.frame + 1 > this.length / 2; // the first clearing throw gets a full rack
      reset = !nextClearing || cleared;
    } else if (this.last && r.scoring === 'bonus') {
      const marked = f[0] === r.full || (f.length >= 2 && f[0] + f[1] === r.full && f[0] !== r.full);
      const max = r.balls === 3 || marked ? 3 : 2;
      frameDone = f.length >= max;
      if (cleared) { reset = true; this.rackStart = f.length; }
    } else {
      frameDone = cleared || f.length >= r.balls;
      reset = frameDone;
    }
    if (frameDone) {
      this.rackStart = 0;
      if (this.last) this.over = true;
      else { this.frames.push([]); this.marks.push([]); }
    }
    return { points, mark, reset, frameDone, over: this.over };
  }

  /** Running totals per frame; null while a bonus is still open. */
  totals() { return totals(this.rules, this.length, this.frames); }

  /** The score so far, counting open bonuses as they stand. */
  get total() { return total(this.rules, this.length, this.frames); }

  /** The best total still possible (used by the drama of the commentators). */
  best() {
    const c = new Scorer(this.rules, this.length);
    c.frames = this.frames.map((f) => f.slice());
    c.marks = this.marks.map((f) => f.slice());
    c.over = this.over;
    c.rackStart = this.rackStart;
    let guard = 60;
    while (!c.over && guard--) {
      const f = c.frames.at(-1).slice(c.rackStart ?? 0);
      const left = this.rules.scoring === 'sum' ? this.rules.full : this.rules.full - f.reduce((a, b) => a + b, 0);
      c.add(left, true);
    }
    return c.total;
  }
}

function frameScore(r, length, frames, i) {
  const f = frames[i];
  const sum = f.reduce((a, b) => a + b, 0);
  if (r.scoring === 'sum') return { v: sum, open: !f.length };
  const strike = f[0] === r.full;
  const spare = !strike && f.length >= 2 && f[0] + f[1] === r.full;
  if (r.scoring === 'current') {
    if (strike) return { v: 30, open: false };
    if (spare) return { v: 10 + f[0], open: false };
    return { v: sum, open: f.length < r.balls };
  }
  if (i === length - 1) {
    const need = r.balls === 3 || strike || spare ? 3 : 2;
    return { v: sum, open: f.length < need };
  }
  const next = frames.slice(i + 1).flat();
  if (strike) return { v: r.full + (next[0] || 0) + (next[1] || 0), open: next.length < 2 };
  if (spare) return { v: r.full + (next[0] || 0), open: next.length < 1 };
  return { v: sum, open: f.length < r.balls && sum < r.full };
}

export function totals(r, length, frames) {
  let run = 0, open = false;
  return frames.map((f, i) => {
    const s = frameScore(r, length, frames, i);
    run += s.v;
    open ||= s.open;
    return open ? null : run;
  });
}
export function total(r, length, frames) {
  return frames.reduce((s, f, i) => s + frameScore(r, length, frames, i).v, 0);
}
/** The highest score a game can have. */
export function maxScore(r, length) {
  if (r.scoring === 'sum') return r.full * length;
  return r.full * 3 * length;
}
/** Is score a better than score b? */
export const better = (r, a, b) => (r.low ? a < b : a > b);
