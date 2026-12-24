// Everything that lies on top of the lane while bowling: score sheets,
// meters, big words, speech bubbles and the buttons.

import { h, $ } from './ui.js';
import { t, onLang } from './i18n.js';
import { totals } from './core/rules.js';
import { RACKS } from './core/specs.js';
import { portrait } from './art.js';

const bar = (cls, label) => h('div', { class: `meter ${cls}` }, h('span', { class: 'meter-name' }, label), h('div', { class: 'meter-track' }, h('i', { class: 'meter-sweet' }), h('b', { class: 'meter-pin' })));

export class Hud {
  constructor(root) {
    this.root = root;
    this.el = h('div', { class: 'hud', hidden: true });
    root.append(this.el);
    this.act = {};
    this.build();
    onLang(() => { const on = !this.el.hidden; this.build(); this.el.hidden = !on; if (this.model) this.scores(...this.model); });
  }

  build() {
    this.el.replaceChildren(
      this.buttons = h('div', { class: 'hud-buttons' },
        h('button', { class: 'icon-btn', 'aria-label': t('Menu'), title: t('Menu'), onClick: () => this.act.menu?.() }, h('span', { class: 'burger' })),
        h('button', { class: 'icon-btn', 'aria-label': t('Switch between 3D and 2D'), title: t('Switch between 3D and 2D'), onClick: () => this.act.view?.() }, this.viewName = h('span', {}, '2D')),
        h('button', { class: 'icon-btn icon-oil', 'aria-label': t('Show the oil on the lane'), title: t('Show the oil on the lane'), onClick: () => this.act.oil?.() }, h('span', { class: 'drop' }))),
      this.sheet = h('div', { class: 'sheets' }),
      this.goal = h('div', { class: 'goal', hidden: true }),
      this.camEl = h('div', { class: 'pin-cam', hidden: true }),
      this.rackEl = h('div', { class: 'rack', 'aria-hidden': 'true' }),
      this.msgs = h('div', { class: 'big-words', 'aria-live': 'polite' }),
      this.bubbles = h('div', { class: 'bubbles' }),
      this.tag = h('div', { class: 'tag', hidden: true }),
      this.met = h('div', { class: 'meters', hidden: true },
        h('div', { class: 'meter-row' }, bar('m-aim', t('Aim')), bar('m-power', t('Power')), bar('m-spin', t('Spin'))),
        h('p', { class: 'meter-help' })),
    );
    this.pins = { aim: $('.m-aim .meter-pin', this.met), power: $('.m-power .meter-pin', this.met), spin: $('.m-spin .meter-pin', this.met) };
  }
  show(on) { this.el.hidden = !on; if (!on) this.bubbles.replaceChildren(); }

  /** The frame around the pin camera's picture. */
  cam(r) { const on = !!r && document.documentElement.dataset.view === '3d'; if (this.camEl.hidden === on) { this.camEl.hidden = !on; this.rackEl.hidden = on; } if (on) Object.assign(this.camEl.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }

  // --- meters -------------------------------------------------------------------
  meters(phase) {
    this.met.hidden = !phase;
    for (const k of ['aim', 'power', 'spin']) $(`.m-${k}`, this.met).classList.toggle('on', k === phase);
    if (phase) $('.meter-help', this.met).textContent = this.touch ? t('Drag sideways to move. Flick up to bowl, or tap three times.') : { aim: t('Step sideways with the arrows. Press to set the aim.'), power: t('Press to set the power.'), spin: t('Press to set the spin and bowl!') }[phase];
  }
  setMeters(s, phase, swing) {
    this.pins.aim.style.left = `${50 + (s.angle / swing) * 48}%`;
    this.pins.power.style.left = `${2 + s.power * 96}%`;
    this.pins.spin.style.left = `${50 + s.spin * 48}%`;
  }

  // --- score sheets ----------------------------------------------------------------
  /** players: [{ name, bowler, scorer }], cur: index of the active one */
  scores(players, cur, rules, length) {
    this.model = [players, cur, rules, length];
    const small = players.length > 2 || innerWidth < 760;
    const list = small && players.length > 1 ? [...players.keys()].filter((i) => i === cur) : [...players.keys()];
    const sheets = list.map((i) => this.oneSheet(players[i], i === cur, rules, length));
    if (small && players.length > 1) sheets.push(h('div', { class: 'others' }, players.map((p, i) => h('span', { class: `other ${i === cur ? 'on' : ''}` }, h('img', { src: portrait(p.bowler), alt: '' }), h('b', {}, p.scorer.total)))));
    this.sheet.replaceChildren(...sheets);
  }
  oneSheet(p, on, rules, length) {
    const sc = p.scorer, tot = totals(rules, length, sc.frames), sum = rules.scoring === 'sum';
    let from = 0, to = length;
    const fit = innerWidth < 520 ? 5 : innerWidth < 900 ? 6 : 10;
    if (length > fit) { from = Math.max(0, Math.min(length - fit, sc.frame - fit + 2)); to = from + fit; }
    const cells = [];
    for (let i = from; i < to; i++) {
      const m = sc.marks[i] || [], n = sum ? 1 : i === length - 1 && rules.scoring === 'bonus' ? 3 : rules.balls;
      cells.push(h('div', { class: `cell ${on && i === sc.frame && !sc.over ? 'now' : ''}` }, h('small', {}, i + 1),
        h('div', { class: 'balls' }, Array.from({ length: n }, (_, j) => h('i', { class: m[j] === 'X' ? 'x' : m[j] === '/' ? 'sp' : '' }, m[j] === 'X' && sum ? String(rules.full) : m[j] ?? ''))),
        h('b', {}, tot[i] ?? '')));
    }
    return h('div', { class: `sheet ${on ? 'on' : ''}` }, h('div', { class: 'who' }, h('img', { src: portrait(p.bowler), alt: '' }), h('span', {}, p.name)), h('div', { class: 'cells' }, cells), h('div', { class: 'total' }, sc.total));
  }

  /** Little dots that show which pins stand. pins: [{ x, z, up, special }] */
  rack(pins) {
    if (!pins) { this.rackEl.replaceChildren(); return; }
    this.rackEl.replaceChildren(...pins.map((p) => h('i', { class: `${p.up ? 'up' : ''} ${p.special || ''}`, style: { left: `${50 + p.x * 88}%`, top: `${88 + p.z * 88}%` } })));
  }
  setGoal(text, balls, left) {
    this.goal.hidden = !text;
    if (text) this.goal.replaceChildren(h('span', {}, text), h('span', { class: 'ball-dots' }, Array.from({ length: balls }, (_, i) => h('i', { class: i < left ? 'full' : '' }))));
  }

  // --- words ------------------------------------------------------------------------
  say(text, cls = '', ms = 1800, sub = '') {
    const e = h('div', { class: `word ${cls}` }, h('span', { class: 'word-main', 'data-text': text }, text), sub ? h('small', {}, sub) : null);
    this.msgs.replaceChildren(e);
    clearTimeout(this.wt);
    this.wt = setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 400); }, ms);
  }
  label(text) { this.tag.hidden = !text; this.tag.textContent = text || ''; }

  /** A speech bubble; at() gives its place on screen every frame. */
  bubble(text, at, ms = 2600, cls = '') {
    const e = h('div', { class: `bubble ${cls}` }, text);
    e.at = at; e.end = performance.now() + ms;
    this.bubbles.append(e); this.follow();
    return e;
  }
  follow() {
    const now = performance.now();
    for (const e of [...this.bubbles.children]) {
      const p = e.at();
      if (now > e.end) { e.remove(); continue; }
      e.style.visibility = p ? 'visible' : 'hidden';
      if (p) { const w = e.offsetWidth / 2 + 8, top = e.offsetHeight + 16; e.style.transform = `translate(${Math.max(w, Math.min(innerWidth - w, p[0]))}px, ${Math.max(top, Math.min(innerHeight - 30, p[1]))}px) translate(-50%, -100%)`; }
    }
  }
}
export const fullRack = (id) => RACKS[id];
