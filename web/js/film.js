// The film sequences: the intro, a meeting with each rival, the ending.
// They are played live on the 3D stage with subtitles; any press skips on.

import { h } from './ui.js';
import { t, N_, liveText } from './i18n.js';
import { CAST } from './core/data.js';
import { RULES } from './core/rules.js';
import { makeLane } from './core/lane.js';
import { Aborted } from './game.js';
import R from '../vendor/rapier.js';

const mix = (a, b, u) => a + (b - a) * u, ease = (u) => u * u * (3 - 2 * u);
/** Camera from a to b: [x, y, z, look x, y, z, field of view] */
const cam = (a, b = a) => (dur) => (mt, p, l) => { const u = ease(Math.min(1, mt / dur)); p.set(mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)); l.set(mix(a[3], b[3], u), mix(a[4], b[4], u), mix(a[5], b[5], u)); return mix(a[6] ?? 40, b[6] ?? a[6] ?? 40, u); };

const RIVALS = {
  flamingo: { clip: ['spin', 'bow', 'taunt'], say: [N_('Is this the competition? How… rustic.'), N_('I shall use one leg. It is only fair.')], pins: N_('Not her! She hooks!'), narr: N_('She has twelve mirrors, one leg on the floor and no mercy.') },
  walrus: { clip: ['stomp', 'talk', 'pump'], say: [N_('Ahoy! Mind the slope. And the other slope.'), N_('Forty years at sea. Never lost a ball. Well, never found one.')], pins: N_('Anybody else feeling seasick?'), narr: N_('Somewhere off the coast, a lane is trying to be level.') },
  penguin: { clip: ['bow', 'moonwalk', 'bow'], say: [N_('Good evening. The dress code is black tie. I came prepared.'), N_('Shall we? The ice is at its best, and so am I.')], pins: N_('I cannot feel my feet. Do I have feet?'), narr: N_('Minus twenty degrees. Perfect weather for a dinner jacket.') },
  frog: { clip: ['jump', 'taunt', 'flex'], say: [N_('Attention! This lane is under military supervision.'), N_('At one sixth of the gravity, you will lose six times as slowly.')], pins: N_('Last time I fell over, it took a week.'), narr: N_('Tranquility Lanes. In space, nobody returns the shoes.') },
  bear: { clip: ['flex', 'stomp', 'pump'], say: [N_('BJÖRN SMASH! Sorry. Björn bowls.'), N_('Loser washes the mead mugs. There are four hundred.')], pins: N_('Shields up! Do we have shields?'), narr: N_('The sagas speak of a bear who threw first and aimed later.') },
  redpanda: { clip: ['bow', 'talk', 'dance'], say: [N_('Welcome. Table for one, humiliation for two.'), N_('I cut the rack so thin that you can read the menu through it.')], pins: N_('Why does he look at us like fish?'), narr: N_('The belt never stops. Neither does Mochi.') },
  goat: { clip: ['spin', 'sing', 'taunt'], say: [N_('I have seen the future. You were in it. Briefly.'), N_('Fewest pins win tonight. Let the restless ones rest.')], pins: N_('Boo! …Did that work?'), narr: N_('At midnight the organ plays itself. Badly.') },
  lion: { clip: ['walk', 'flex', 'taunt'], say: [N_('So. The one with the borrowed shoes has come all the way to my palace.'), N_('I have never lost. I own the scoreboard.')], pins: N_('Chins up, everybody. He likes us shiny.'), narr: N_('And so it comes down to five frames, a crown, and a great deal of hair.') },
};

export class Films {
  constructor({ game, stage, audio, root }) { Object.assign(this, { game, stage, audio, root }); }

  press() { if (!this.on) return false; this.next = true; return true; }
  skip() { if (!this.on) return false; this.quit = true; this.next = true; return true; }

  async run(script) {
    const g = this.game, s = this.stage;
    this.on = true; this.quit = this.next = false; g.aborted = false;
    this.sub = h('p', { class: 'subtitle' });
    const btn = h('button', { class: 'btn btn-ghost film-skip', onClick: (e) => { e.stopPropagation(); this.skip(); } }); liveText(btn, () => t('Skip film'));
    this.el = h('div', { class: 'film', onClick: () => this.press() }, h('i', { class: 'bar-top' }), h('i', { class: 'bar-bottom' }), this.sub, btn);
    this.root.append(this.el); requestAnimationFrame(() => this.el.classList.add('in'));
    s.freeActor = true; g.slowT = 0; for (const p of s.people.values()) { p.free = true; p.ch.visible = false; }
    try { await script(this); } catch (e) { if (!(e instanceof Aborted) && e !== this) throw e; } finally {
      s.freeActor = false; s.film = null; this.on = false; liveText(this.sub, null); this.el.classList.remove('in'); const el = this.el; setTimeout(() => el.remove(), 500);
      for (const p of s.people.values()) { p.free = false; p.ch.visible = false; }
      s.stopSweep(); if (g.l) { g.l.sim.dispose(); g.l = null; }
    }
  }
  /** One shot: { cam, dur, text, who (speaks), go(u, t) each frame } */
  async shot({ cam: c, dur = 3.5, text, who, go, mood }) {
    if (this.quit) throw this;
    const s = this.stage; this.next = false;
    s.film = c(dur); s.view('film', { cut: true });
    this.sub.classList.toggle('narr', !who);
    liveText(this.sub, text ? () => (who ? `${CAST[who]?.name || t(who)}: ` : '') + t(text) : () => '');
    if (who && CAST[who]) this.audio.voice(who); else if (who) this.audio.sfx('squeak');
    if (mood) s.crowdMood(mood);
    let tt = 0;
    await this.game.until((dt) => { tt += dt; go?.(Math.min(1, tt / dur), tt); return tt >= dur || this.next; });
    if (this.quit) throw this;
  }
  /** Puts somebody on the approach. */
  async actor(name, x, z, ry = 0, clip = 'idle') { const p = await this.stage.person(name); p.free = true; p.ch.visible = true; p.ch.position.set(x, 0, z); p.ch.rotation.y = ry; p.an.look = { x: 0, y: 0 }; p.an.play(clip, { fade: 0 }); return p; }
  lane(alley, rules = 'tenpin') {
    const g = this.game, l = makeLane(R, { alley, rules: RULES[rules], seed: 7, antics: 0 });
    g.l = l; l.pin = RULES[rules].pin; g.fullRack = true; g.film = []; g.log = []; g.near = g.gone = true; g.struck = true; g.rules = RULES[rules];
    this.stage.setLane(l, l.pin, false); this.stage.setBall('#d0202f', l.pin); this.stage.inHand = false; return l;
  }
  pins(mood, pose = 'rest') { for (const p of this.stage.pinList()) p.act(typeof mood === 'function' ? mood(p) : mood, pose, 0); }

  async intro() {
    const s = this.stage, A = this.audio;
    s.load('classic', { seed: 3 }); A.music('title');
    await Promise.all(['moose', 'raccoon', 'lion', 'duck'].map((n) => s.person(n)));
    await this.run(async () => {
      const l = this.lane('classic'); this.pins('calm');
      await this.shot({ cam: cam([0, 3.1, -9, 0, 2.6, -19, 50], [0, 1.6, -13.4, 0, 1.9, -19, 42]), dur: 4.5, text: N_('Once upon a Thursday, in a town where the shoes are rented and the animals pay…') });
      const b = await this.actor('moose', -0.3, 2.2, 0.1, 'wave'), r = await this.actor('raccoon', -1.35, 1.7, 0.35, 'idle');
      await this.shot({ cam: cam([0.9, 1.4, 6, -0.4, 1.05, 2, 36], [0.5, 1.35, 5.2, -0.4, 1.1, 2, 34]), dur: 4.2, who: 'moose', text: N_('Welcome to Bosse’s Bowl-O-Rama! Mind the antlers. And the chandelier.') });
      this.pins((p) => (p.i % 3 ? 'nervous' : 'scared')); s.pinList()[0].act('scared', 'cover', 0);
      await this.shot({ cam: cam([0.55, 0.42, -17.3, 0, 0.24, -18.5, 40], [0.3, 0.36, -17.45, 0, 0.26, -18.5, 36]), dur: 3.6, who: N_('A pin'), text: N_('Is it league night already? Somebody hold my hand.') });
      b.an.play('shock', { fade: 0.2 }); r.an.play('shock', { fade: 0.2 }); const k = await this.actor('lion', 1.6, 7.4, Math.PI, 'walk');
      await this.shot({ cam: cam([-1.6, 0.35, 1.8, 1, 1.2, 5.5, 46], [-0.9, 0.7, 1.4, 0.9, 1.25, 4, 42]), dur: 4, go: (u, tt) => { k.ch.position.z = 7.4 - tt * 0.85; }, mood: 'gasp', text: N_('And then the doors flew open.') });
      k.ch.position.set(0.7, 0, 3.4); k.ch.rotation.y = 0.15; k.an.play('flex', { fade: 0.2 });
      await this.shot({ cam: cam([0.2, 0.9, 6.6, 0.7, 1.25, 3.4, 36], [0.4, 1.2, 5.7, 0.7, 1.4, 3.4, 32]), dur: 4, who: 'lion', text: N_('This town has one champion. He has excellent hair.') });
      r.an.play('talk', { fade: 0.2 }); r.ch.rotation.y = 0.1;
      await this.shot({ cam: cam([-1.1, 1.15, 3.7, -1.35, 0.98, 1.7, 30]), dur: 3.6, who: 'raccoon', text: N_('He bought the league. Funny how he has not lost since.') });
      this.pins('nervous');
      await this.shot({ cam: cam([0.8, 0.5, -4, 0, 0.2, -12, 46], [0.3, 0.5, -9.5, 0, 0.15, -18, 40]), dur: 2.6, text: N_('But somewhere out there is a bowler with borrowed shoes and nothing to lose…'), go: (() => { let done; return () => { if (!done) { done = true; l.sim.roll({ x: 0.25, angle: -0.0062, power: 0.72, spin: -0.42 }); } }; })() });
      this.pins('scream', 'up'); this.game.fullRack = true;
      await this.shot({ cam: cam([0.5, 0.45, -16.2, 0, 0.18, -18.7, 42], [0.35, 0.6, -16.3, 0, 0.18, -18.7, 38]), dur: 3.4, mood: 'cheer', go: (u) => { if (u > 0.35 && !this.conf) { this.conf = true; s.confetti(); A.crowd('cheer'); } } });
      this.conf = false;
      const who = ['moose', 'raccoon', 'duck']; for (const [i, n] of who.entries()) await this.actor(n, (i - 1) * 1.15, 1.8, 0, ['wave', 'dance', 'jump'][i]); k.ch.visible = false; s.confetti();
      await this.shot({ cam: cam([0, 0.9, 7.2, 0, 1.0, 1.8, 38], [0, 1.2, 6.2, 0, 1.0, 1.8, 36]), dur: 4.4, text: N_('…and that bowler is you. Please return the shoes afterwards.'), mood: 'cheer' });
    });
  }

  async rival(level, me) {
    const who = level.rival, f = RIVALS[who], s = this.stage, A = this.audio;
    s.load(level.alley, { seed: level.id }); A.music(level.alley, level.id);
    await Promise.all([s.person(who), s.person(me)]);
    const H = s.people.get(who).h, h2 = s.people.get(me).h;
    await this.run(async () => {
      this.lane(level.alley, level.rules); this.pins('calm');
      await this.shot({ cam: cam([1.5, 2.6, 1.5, 0, 1.2, -12, 50], [-0.7, 1.5, -6, 0, 0.9, -18, 44]), dur: 4.4, text: f.narr });
      const b = await this.actor(who, 0.35, 5.6, Math.PI * 0.98, 'walk');
      await this.shot({ cam: cam([-0.75, 0.3, 0.6, 0.4, H * 0.62, 4, 46], [-0.45, 0.5, 0.5, 0.35, H * 0.66, 3, 42]), dur: 3.4, mood: 'cheer', go: (u, tt) => { b.ch.position.z = Math.max(2.8, 5.6 - tt * 0.85); if (tt > 3.2) b.an.play(f.clip[0], { fade: 0.2 }); } });
      A.crowd('cheer', 0.7); b.ch.position.z = 2.6; b.ch.rotation.y = Math.PI + 0.3; b.an.play(f.clip[0], { fade: 0.15 });
      await this.shot({ cam: cam([-0.55, H * 0.8, 0.1, 0.35, H * 0.72, 2.6, 38], [-0.35, H * 0.86, 0.6, 0.35, H * 0.76, 2.6, 34]), dur: 4, who, text: f.say[0] });
      this.pins((p) => (p.i % 2 ? 'nervous' : 'scared'));
      await this.shot({ cam: cam([0.5, 0.4, -17.3, 0, 0.22, -18.5, 38], [0.25, 0.34, -17.45, 0, 0.24, -18.5, 34]), dur: 3, who: N_('A pin'), text: f.pins });
      const m = await this.actor(me, -0.75, 2.4, Math.PI * 0.62, 'talk'); b.ch.position.set(0.75, 0, 2.5); b.ch.rotation.y = -Math.PI * 0.62; b.an.play(f.clip[2], { fade: 0.2 });
      const hh = Math.max(H, h2) * 0.62;
      await this.shot({ cam: cam([0, hh + 0.1, -1.4, 0, hh, 2.4, 42], [0, hh + 0.05, -0.9, 0, hh, 2.4, 40]), dur: 4, who, text: f.say[1] });
      m.an.play('flex', { fade: 0.2 });
    });
  }

  async ending(me) {
    const s = this.stage, A = this.audio, all = Object.keys(CAST), front = [me, ...all.filter((n) => n !== me && n !== 'lion')].slice(0, 6);
    s.load('palace', { seed: 40 }); A.music('title');
    await Promise.all([s.person('lion'), ...front.map((n) => s.person(n))]);
    await this.run(async () => {
      this.lane('palace'); this.pins('happy', 'wave');
      const k = await this.actor('lion', 0, 2.6, 0.1, 'slump');
      await this.shot({ cam: cam([0.9, 1.7, 6.2, 0, 1.0, 2.6, 38], [0.4, 1.3, 5.2, 0, 1.15, 2.6, 34]), dur: 4.4, who: 'lion', text: N_('Beaten. By rented shoes. My mane will never recover.') });
      k.ch.position.set(0.85, 0, 2.6); k.ch.rotation.y = -0.9; k.an.play('bow', { fade: 0.2 }); const m = await this.actor(me, -0.75, 2.6, 0.7, 'wave');
      await this.shot({ cam: cam([0, 1.3, 7, 0, 0.95, 2.6, 36], [0, 1.2, 6.2, 0, 0.95, 2.6, 34]), dur: 4.4, who: 'lion', text: N_('The crown is yours. Careful, it sheds.'), mood: 'clap' });
      m.an.play('flex', { fade: 0.2 }); A.crowd('cheer'); s.confetti();
      await this.shot({ cam: cam([0.5, 0.4, -17.2, 0, 0.24, -18.5, 40], [0, 0.4, -17.2, 0, 0.24, -18.5, 38]), dur: 3.6, who: N_('A pin'), text: N_('Does this mean we get the weekend off?') });
      for (const [i, n] of front.entries()) await this.actor(n, (i - 2.5) * 1.1, 1.4 + Math.abs(i - 2.5) * 0.35, 0, ['dance', 'jump', 'moonwalk', 'spin', 'clap', 'dance'][i]);
      k.ch.position.set(0, 0, 3.4); k.ch.rotation.y = 0; k.an.play('dance', { fade: 0.3 });
      const line = [N_('And so the league belonged to everybody again.'), N_('Bosse got a taller chandelier. Dolores learned to stand on two legs, briefly.'), N_('The pins formed a union. They still fall over, but only during working hours.'), N_('The end. Now return the shoes.')];
      for (const [i, x] of line.entries()) { s.confetti(); if (!(i % 2)) A.crowd('cheer', 0.7); await this.shot({ cam: cam([-1.6 + i, 1.3, 8.6, 0, 1.0, 2, 42], [-0.6 + i, 1.7, 9.2, 0, 1.05, 2, 42]), dur: 4.6, text: x, mood: 'cheer' }); }
    });
  }
}
