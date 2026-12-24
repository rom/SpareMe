// Runs the bowling: whose turn it is, the throw, the crash, the score.
// Draws through a view (3D stage or 2D board) and knows nothing about menus.

import R from '../vendor/rapier.js';
import { makeLane } from './core/lane.js';
import { BALLS, PINS } from './core/specs.js';
import { RULES, Scorer, better } from './core/rules.js';
import { ALLEYS, CAST, DIFFICULTIES, SAB_LIST, SABOTAGES } from './core/data.js';
import { think } from './core/ai.js';
import { rng } from './core/rng.js';
import { RELEASE } from './gfx/anim.js';
import { SAY, PIN_SAY } from './texts.js';
import { t } from './i18n.js';
import * as settings from './settings.js';
import { isHeld } from './input.js';

const pick = (l) => l[Math.floor(Math.random() * l.length)];
export class Aborted extends Error {}

export class Game {
  constructor({ view, hud, controls, audio, chooseSabotage }) {
    Object.assign(this, { view, hud, controls, audio, chooseSabotage });
    this.waits = []; this.paused = false; this.l = null; this.slow = 1; this.playing = false;
  }

  // --- time ----------------------------------------------------------------------
  /** Resolves when cond() is true; rejects when the game is abandoned. */
  until(cond) { if (this.aborted) return Promise.reject(new Aborted()); return new Promise((ok, no) => this.waits.push({ cond, ok, no })); }
  wait(s) { let left = s; return this.until((dt) => (left -= dt) <= 0); }

  tick(dt) {
    if (this.paused) { this.view.render(); return; }
    dt = Math.min(dt, 0.05);
    const fast = this.playing && isHeld('speed') && this.controls.phase === 'off' ? 3 : 1;
    const want = this.slowT > 0 ? this.slowK : 1;
    this.slowT -= dt; this.slow += (want - this.slow) * Math.min(1, dt * (want < this.slow ? 40 : 5));
    const gt = dt * this.slow * fast;
    if (this.l) {
      if (this.replay) this.playReplay(dt * fast);
      else { this.l.sim.step(gt); this.events(); if (this.l) this.view.place(this.record()); }
    }
    if (this.controls.phase !== 'off') { const g = this.controls.update(dt); this.view.standAt(this.controls.x); this.view.guide(g); } else this.view.guide(null);
    for (const w of [...this.waits]) if (w.cond(dt * fast)) { this.waits.splice(this.waits.indexOf(w), 1); w.ok(); }
    // a close-up of the pins while aiming, where there is room for it
    const cam = this.controls.phase !== 'off' && settings.get().pinCam && innerWidth > 900 && this.l, em = parseFloat(getComputedStyle(document.documentElement).fontSize);
    this.view.pinRect = cam ? { x: innerWidth - 19 * em, y: 56, w: 14.5 * em, h: 9 * em } : null; this.hud.cam(this.view.pinRect);
    this.view.update(dt * fast, gt);
    this.view.render();
    this.hud.follow();
  }

  abort() {
    this.aborted = true; this.playing = false; this.controls.cancel(); this.replay = null; this.slowT = 0;
    const l = this.waits; this.waits = [];
    for (const w of l) w.no(new Aborted());
    this.audio.roll(0);
    this.hud.bubbles.replaceChildren(); this.hud.label(null);
  }
  async attach(view) {
    this.view = view;
    if (!this.l) return;
    view.load(this.o.alley, { seed: this.seed, animals: this.o.crowd });
    view.setLane(this.l, this.l.pin, this.o.bumpers, this.skin); view.setBall(...this.ball);
    view.inHand = true; await view.setCast(this.castNames, this.p?.bowler);
    view.inHand = this.l.sim.state === 'idle'; view.showOil(this.oil ? 1 : 0);
    view.view(this.controls.phase !== 'off' ? 'aim' : 'follow', { cut: true });
  }

  // --- physics to picture and sound ----------------------------------------------------
  record() {
    const s = this.l.sim, snap = s.snapshot();
    if (s.state === 'rolling') { this.film.push({ t: s.rollTime, snap }); if (this.film.length > 900) this.film.shift(); }
    return snap;
  }
  events() {
    const s = this.l.sim, list = s.events.splice(0);
    for (const e of list) { e.t = s.rollTime; this.log.push(e); this.show(e); }
    if (s.state !== 'rolling') { if (this.rolled) { this.audio.roll(0); this.rolled = false; } return; }
    this.rolled = true;
    const b = s.ball.translation(), v = s.ball.linvel();
    this.audio.roll(s.ballGone || b.z < -19 ? 0 : Math.min(1, Math.hypot(v.x, v.z) / 11), b.x, s.inGutter);
    if (!this.near && b.z < -14.6) { this.near = true; if (!s.inGutter) { this.view.feel('near'); if (Math.random() < 0.3 && !this.trick) this.pinSays('coming'); } this.view.view('pins'); }
    else if (!this.gone && b.z < -2.2) { this.gone = true; this.view.view('follow'); this.view.feel('coming'); }
    if (s.firstHit && this.fullRack && !this.struck && !s.standing().length) this.onStrike();
  }
  show(e) {
    this.view.pinEvent(e); this.audio.event(e, this.slow);
    if (e.type === 'gutter') { this.view.feel('laugh'); this.view.crowdMood('gasp'); if (Math.random() < 0.6) this.pinSays('gutter'); }
    if (e.type === 'impact' && !this.replay) { this.slowT = this.fullRack ? 1.0 : 0.45; this.slowK = this.fullRack && e.power > 0.35 ? 0.2 : 0.4; if (this.calm) this.slowT = 0; this.audio.duck(1.4); }
  }
  onStrike() {
    this.struck = true;
    if (this.rules.low) return;
    this.slowT = Math.max(this.slowT, 0.5);
    this.p.row = (this.p.row || 0) + 1;
    const n = this.p.row, name = n === 1 ? t('Strike!') : n === 2 ? t('Double!') : n === 3 ? t('Turkey!') : t('{n} in a row!', { n });
    this.hud.say(name, 'strike', 2600);
    this.audio.sfx('strike'); this.audio.crowd('cheer'); this.view.crowdMood('cheer', 5); this.view.confetti();
  }
  pinSays(kind) {
    if (!settings.get().quips) return;
    const v = this.view, up = this.l.sim.standing(); if (!up.length) return;
    const i = pick(up); this.hud.bubble(t(pick(PIN_SAY[kind])), () => v.pinSpot(i), 2200, 'pin');
    this.audio.sfx('squeak');
  }
  speak(kind, who = this.p) {
    if (!settings.get().quips) return;
    const v = this.view, line = kind === 'line' ? CAST[who.bowler].line : pick(SAY[kind]);
    this.hud.bubble(t(line), () => v.speechSpot(who.bowler), 2800);
    this.audio.voice(who.bowler);
  }

  // --- lane ----------------------------------------------------------------------------
  newLane(sabotage = null, rack = null) {
    const o = this.o, d = this.diff;
    this.l?.sim.dispose();
    const st = CAST[this.p.bowler].stats, pin = this.trick ? this.trick.pin : this.rules.pin, sp = BALLS[pin];
    const l = makeLane(R, { alley: o.alley, rules: this.rules, level: this.trick, seed: Math.floor(this.rand() * 1e9), bumpers: o.bumpers, sabotage, antics: settings.get().antics ? d.antics : 0,
      ballOverride: { vMax: sp.vMax * (1 + 0.035 * (st[0] - 3)) } });
    l.sim.time = this.clock || 0; l.pin = pin;
    if (rack) l.sim.setRack(rack);
    this.l = l; this.fullRack = !rack;
    this.view.setLane(l, pin, o.bumpers, this.skin);
    this.showRack();
  }
  showRack() { this.hud.rack(this.l.sim.pins.map((p) => ({ x: p.d.x, z: p.d.z, up: !p.down && !p.gone && this.l.sim.isUp(p), special: p.special }))); }
  pinsUp() { const s = this.l.sim; return s.standing().map((i) => ({ x: s.pins[i].rest.x, z: s.pins[i].rest.z, i, value: this.rules.values?.[i], special: s.pins[i].special })); }

  // --- one throw -------------------------------------------------------------------------
  async throwOnce() {
    const p = this.p, v = this.view, sim = this.l.sim, spec = sim.ballSpec, st = CAST[p.bowler].stats, pinType = this.l.pin;
    this.near = this.gone = this.struck = false; this.film = []; this.log = []; this.replay = null;
    const pins = this.pinsUp().filter((q) => q.special !== 'friend'), gold = pins.filter((q) => q.special === 'gold');
    v.inHand = true; v.phaseHold(); v.view('aim', { cut: this.cut }); this.cut = false;
    v.feel('aim');
    const aimPins = gold.length ? gold : pins, full = this.fullRack && !gold.length && !this.trick;
    let shot;
    if (p.cpu) {
      await this.wait(0.9 + Math.random() * 0.5);
      const rand = { gauss: this.rand.gauss, range: this.rand.range };
      shot = think({ pinType, surface: this.l.surface, pins: aimPins, full, low: this.rules.low, skill: p.skill, stats: st, rand, t0: sim.time + 0.8 + RELEASE, obstacles: sim.obstacles });
      v.standAt(shot.x); await this.wait(0.8);
    } else {
      const c = { spec, pinR: Math.max(...PINS[pinType].profile.map((q) => q[1])), surface: this.l.surface, sim, diff: this.diff, stats: st, pins: aimPins, full, low: this.rules.low, obstacles: sim.obstacles, delay: RELEASE };
      this.controls.onStep = () => this.audio.sfx('step');
      const got = this.controls.get(c); let s2 = null; got.then((s) => (s2 = s));
      await this.until(() => s2); shot = s2;
    }
    this.audio.sfx('step');
    v.standAt(shot.x); v.throwNow(); v.view('throw');
    await this.until(() => this.view.releaseReached());
    this.view.inHand = false; sim.roll(shot); this.audio.sfx('drop');
    await this.until(() => sim.state === 'done');
    this.audio.roll(0);
    const r = sim.result();
    p.throws = (p.throws || 0) + 1;
    this.clock = sim.time;
    this.showRack();
    return r;
  }

  /** What the ten-pin people call a split. */
  isSplit(left) {
    if (left.length < 2 || this.trick) return false;
    const P = this.l.sim.pins; if (left.includes(0)) return false;
    const xs = left.map((i) => P[i].home.x).sort((a, b) => a - b);
    return xs.some((x, i) => i && x - xs[i - 1] > 0.4);
  }

  async replayStrike() {
    if (!settings.get().replays || this.calm || !this.film.length) return;
    const hit = this.log.find((e) => e.type === 'impact'); if (!hit) return;
    this.hud.label(t('Replay')); this.audio.sfx('whoosh');
    for (const p of this.view.pinList()) p.act('scared', 'up', 9);
    this.view.view(pick(['low', 'top', 'back']), { cut: true });
    this.replay = { t: hit.t - 0.28, end: hit.t + 1.25, k: 0.32, i: 0, e: this.log.findIndex((e) => e.t >= hit.t - 0.28) };
    try { await this.until(() => !this.replay || this.skip); } finally { this.replay = null; this.skip = false; this.hud.label(null); }
  }
  playReplay(dt) {
    const r = this.replay, F = this.film; r.t += dt * r.k;
    while (r.i < F.length - 1 && F[r.i + 1].t < r.t) r.i++;
    const a = F[r.i], b = F[Math.min(F.length - 1, r.i + 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (r.t - a.t) / (b.t - a.t))) : 0;
    const s = (this.mix = this.mix?.length === a.snap.length ? this.mix : new Float32Array(a.snap.length));
    for (let k = 0; k < s.length; k += 7) {
      let dot = 0; for (let j = 3; j < 7; j++) dot += a.snap[k + j] * b.snap[k + j];
      for (let j = 0; j < 7; j++) s[k + j] = a.snap[k + j] * (1 - u) + b.snap[k + j] * u * (j > 2 && dot < 0 ? -1 : 1);
      const n = Math.hypot(s[k + 3], s[k + 4], s[k + 5], s[k + 6]) || 1; for (let j = 3; j < 7; j++) s[k + j] /= n;
    }
    this.view.place(s);
    while (this.log[r.e] && this.log[r.e].t < r.t) { const e = this.log[r.e++]; this.view.pinEvent(e); this.audio.event(e, 0.45); }
    if (r.t > r.end) this.replay = null;
  }

  // --- a whole game ------------------------------------------------------------------------
  /**
   * o: { mode, rules, alley, difficulty, length, level, players: [{ name,
   * bowler, cpu, skill }], sabotage, crowd, bumpers, seed, start(i) }
   * Resolves { players, winner } or, for trick levels, { throws, pins, done }.
   */
  async play(o) {
    this.o = o; this.playing = true; this.aborted = this.skip = false; this.replay = null; this.diff = DIFFICULTIES[o.difficulty]; this.seed = o.seed ?? Math.floor(Math.random() * 1e9); this.rand = rng(this.seed);
    this.rules = RULES[o.rules || 'tenpin']; this.length = o.length || this.rules.lengths[0]; this.trick = o.level && o.level.goal !== 'boss' ? o.level : null;
    o.bumpers ??= this.diff.bumpers;
    this.clock = 0; this.calm = settings.get().reduceMotion; this.view.calm = this.calm; this.slowT = 0; this.l = null; this.cut = true;
    const skin = settings.get().pins; this.skin = skin === 'venue' ? o.alley : skin;
    this.players = o.players.map((p) => ({ ...p, scorer: new Scorer(this.rules, this.length), rolls: [], row: 0 }));
    this.view.load(o.alley, { seed: this.seed % 97, animals: o.crowd });
    this.audio.music(o.music ?? o.alley, o.level?.id || 0);
    this.hud.show(true); this.hud.setGoal(null); this.hud.rack(null);
    try {
      return this.trick ? await this.playTrick() : await this.playGame();
    } finally { this.playing = false; this.controls.cancel(); this.hud.label(null); }
  }

  async turn(i, sabotage, rack, first) {
    const p = (this.p = this.players[i]);
    this.view.stopSweep();
    this.controls.x = 0;
    this.ball = [settings.get().ball && !p.cpu && i === 0 ? settings.get().ball : CAST[p.bowler].ball, this.rules.pin];
    if (this.trick) this.ball[1] = this.trick.pin;
    if (first !== false) this.newLane(sabotage, rack);
    this.view.setBall(...this.ball);
    this.castNames = [...new Set(this.players.map((q) => q.bowler))];
    this.view.inHand = true;
    await this.view.setCast(this.castNames, p.bowler);
    this.view.standAt(0);
    if (!this.trick) this.hud.scores(this.players, i, this.rules, this.length);
  }

  async playGame() {
    const { players: P, rules, o } = this, sum = rules.scoring === 'sum';
    let first = true;
    for (let round = 0; P.some((p) => !p.scorer.over); round++) for (let i = 0; i < P.length; i++) {
      const p = P[i], sc = p.scorer; if (sc.over) continue;
      const sab = p.sabotage; p.sabotage = null;
      const rack = p.rack; p.rack = null;
      await this.turn(i, sab, rack);
      this.cut = true;
      if (P.length > 1 || first) { this.hud.say(p.name, 'turn', 1100, sum ? t('Throw {n} of {m}', { n: sc.frame + 1, m: this.length }) : t('Frame {n} of {m}', { n: sc.frame + 1, m: this.length })); this.audio.sfx('turn'); }
      if (first && P.length > 1 && P[1]?.cpu && this.o.mode !== 'demo') { const w = P[1]; setTimeout(() => this.playing && this.o === o && this.speak('line', w), 1300); }
      first = false;
      if (sab) { this.view.view('follow', { cut: true }); this.hud.say(t(SABOTAGES[sab].name), 'sabo', 1500); this.audio.sfx('sabotage'); await this.sabTour(); this.speak('sabotage'); this.cut = true; }
      const throws = sum ? Math.min(5, this.length / 2 - (sc.frame % (this.length / 2))) : 99;
      for (let k = 0; k < throws; k++) {
        const r = await this.throwOnce();
        const pts = sc.points(r.knocked), cleared = !r.left.length, res = sc.add(pts, cleared);
        p.rolls.push([pts, cleared ? 1 : 0]);
        this.hud.scores(P, i, rules, this.length);
        const end = res.frameDone && (!sum || k === throws - 1), more = !end && !res.over;
        await this.react(r, res, pts, cleared, more);
        if (sum && end && !res.reset) p.rack = this.standingRack();
        if (res.over || end) break;
        await this.setPins(r.left, res.reset, () => (res.reset ? this.newLane(null) : this.clean()));
      }
      await this.wait(0.35);
    }
    const best = P.reduce((a, b) => (better(rules, b.scorer.total, a.scorer.total) ? b : a));
    const tie = P.filter((p) => p.scorer.total === best.scorer.total).length > 1;
    return { players: P, winner: tie ? null : best };
  }
  /** The camera has a look at the mischief. */
  async sabTour() { this.view.view('sab', { cut: true }); await this.wait(1.7); }

  standingRack() { const s = this.l.sim, up = s.standing(); return s.pins.map((p, i) => ({ ...p.d, x: p.rest.x, z: p.rest.z + 18.29, trait: null, y: 0, off: !up.includes(i) })).filter((p) => !p.off); }
  clean() { this.l.sim.sweep({ deadwood: this.rules.deadwood }); this.fullRack = false; this.view.place(this.l.sim.snapshot()); this.showRack(); }
  /** The pinsetter's work: with a machine, or by hand where wood stays put. */
  async setPins(up, fresh, swap) {
    if (this.rules.deadwood && !fresh) { swap(); await this.wait(0.3); return; }
    this.audio.sfx('machine');
    let done = false; this.view.sweep(up, swap, fresh, 1.35).then(() => (done = true));
    await this.until(() => done);
  }

  async react(r, res, pts, cleared, more) {
    const v = this.view, p = this.p, low = this.rules.low, big = this.players.length > 1 || this.trick;
    v.feel('after', { left: r.left.length });
    if (low) {
      const good = pts > 0 && pts <= 2; if (pts === 0) { this.hud.say(t('Missed: that costs ten!'), 'bad', 1900); this.audio.crowd('aww'); v.crowdMood('sad'); } else { this.hud.say(String(pts), good ? 'good' : '', 1300); if (good) { this.audio.crowd('clap'); v.crowdMood('clap'); } }
      v.view('celebrate'); v.emote(v.mood(p.bowler, good ? 'joy' : 'sad')); await this.wait(1.8); return;
    }
    if (res.mark === 'strike') {
      if (!this.struck) { // a no-tap strike, or a nine-pin full house
        this.fullRack = true; this.onStrike();
      }
      await this.wait(1.1); await this.replayStrike();
      v.view('celebrate', { cut: true }); v.emote(v.mood(p.bowler, 'joy')); this.speak('strike'); await this.wait(2.3);
      if (this.o.sabotage && settings.get().sabotage && !p.scorer.over) await this.sabotage(p);
      return;
    }
    p.row = 0;
    if (res.mark === 'spare') { this.hud.say(t('Spare!'), 'spare', 2000); this.audio.sfx('spare'); this.audio.crowd('cheer', 0.6); v.crowdMood('clap', 4); v.view('celebrate'); v.emote(v.mood(p.bowler, 'joy')); this.speak('spare'); await this.wait(2.2); return; }
    if (cleared) { this.hud.say(t('All clear!'), 'spare', 1700); this.audio.crowd('clap'); v.crowdMood('clap', 3); await this.wait(1.4); return; }
    if (r.gutter) { this.hud.say(t('Gutter ball'), 'bad', 1700); this.audio.crowd('aww'); v.crowdMood('sad', 3); v.view('celebrate'); v.emote(v.mood(p.bowler, 'sad')); this.speak('gutter'); await this.wait(2.1); return; }
    const split = more && this.isSplit(r.left);
    this.hud.say(split ? t('Split!') : pts ? String(pts) : t('Nothing!'), split ? 'bad' : '', 1300);
    if (r.left.length === 1 && more) { v.view('last'); this.pinSays('smug'); this.audio.sfx('smug'); await this.wait(1.9); return; }
    if (split) { v.view('top'); this.audio.crowd('gasp'); this.speak('split'); await this.wait(1.6); return; }
    if (!more && big) { v.view('celebrate'); v.emote(v.mood(p.bowler, pts >= 5 ? 'joy' : 'sad')); this.audio.crowd(pts >= 5 ? 'clap' : 'aww', 0.5); this.speak(pts >= 5 ? 'good' : 'few'); await this.wait(1.7); return; }
    await this.wait(0.9);
  }

  /** A strike lets you trouble the next one. */
  async sabotage(p) {
    const P = this.players, i = P.indexOf(p); let q = null;
    for (let k = 1; k < P.length; k++) { const x = P[(i + k) % P.length]; if (!x.scorer.over) { q = x; break; } }
    if (!q || q.sabotage) return;
    const list = SAB_LIST.map((s) => [this.rand(), s]).sort((a, b) => a[0] - b[0]).slice(0, 3).map((x) => x[1]);
    if (p.cpu) { q.sabotage = list[0].id; this.hud.say(t(list[0].name), 'sabo', 1500, t('for {name}', { name: q.name })); await this.wait(1.4); return; }
    let chosen; this.chooseSabotage(list, q).then((id) => (chosen = id || null));
    await this.until(() => chosen !== undefined);
    q.sabotage = chosen;
  }

  // --- the solo levels with a goal --------------------------------------------------------------
  async playTrick() {
    const lv = this.trick, balls = Math.max(1, lv.balls + this.diff.extra);
    await this.turn(0);
    const goal = goalText(lv);
    let felled = 0, throws = 0, done = false, lost = false;
    this.hud.sheet.replaceChildren(); this.hud.setGoal(goal, balls, balls);
    this.hud.say(t(lv.title), 'turn', 1900, goal); this.audio.sfx('turn');
    this.view.view('tour', { cut: true }); await this.wait(2.6); this.cut = true;
    while (throws < balls && !done && !lost) {
      const all = this.fullRack && this.l.sim.pins.length === 10; if (!all) this.fullRack = false;
      const r = await this.throwOnce(); throws++; felled += r.knocked.length;
      this.hud.setGoal(goal, balls, balls - throws);
      const S = this.l.sim, up = r.left.map((i) => S.pins[i]);
      lost = S.pins.some((q) => q.special === 'friend' && !r.left.includes(q.i));
      done = !lost && (lv.goal === 'count' ? felled >= lv.n : lv.goal === 'gold' ? !up.some((q) => q.special === 'gold') : !up.some((q) => q.special !== 'friend'));
      const go = lv.goal === 'count' && done && throws < balls && up.length; // more pins, more stars
      if (go && felled < lv.stars[0]) done = false;
      const c = done || lost || throws === balls;
      if (lost) { this.hud.say(t('Oh no, not that one!'), 'bad', 2000); this.audio.crowd('gasp'); this.view.crowdMood('gasp'); await this.wait(1.6); break; }
      if (c) {
        const ok = done || (lv.goal === 'count' && felled >= lv.n); done = ok;
        if (!this.struck) this.hud.say(ok ? t('Level cleared!') : t('Out of balls'), ok ? 'strike' : 'bad', 2200);
        this.audio.crowd(ok ? 'cheer' : 'aww'); this.view.crowdMood(ok ? 'cheer' : 'sad', 5); if (ok) { this.view.confetti(); this.audio.sfx('strike'); }
        await this.wait(0.9); if (ok) await this.replayStrike();
        this.view.view('celebrate', { cut: true }); this.view.emote(this.view.mood(this.p.bowler, ok ? 'joy' : 'sad')); this.speak(ok ? 'strike' : 'few'); await this.wait(2.4);
        break;
      }
      await this.react(r, { mark: '' }, r.knocked.length, false, true);
      await this.setPins(r.left, false, () => this.clean());
    }
    if (lv.goal === 'count' && felled >= lv.n) done = true;
    const pins = lv.goal === 'count' ? felled : Math.min(felled, lv.pins.length);
    return { throws, pins, done, balls };
  }
}

export function goalText(lv) {
  if (lv.goal === 'count') return t('Knock down {n} pins or more', { n: lv.n });
  if (lv.goal === 'gold') return t('Hit the golden pins');
  if (lv.goal === 'guard') return t('Clear all but the friendly pins');
  if (lv.goal === 'boss') return t('Beat {name}', { name: CAST[lv.rival].name });
  return t('Clear every pin');
}
export const alleyOf = (id) => ALLEYS[id];
