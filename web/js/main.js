// Spare Me! – start-up, screens and the flow between them.
//
// Two canvases fill the page: the 3D stage and the flat 2D board. DOM screens
// lie on top. Behind the title the computer plays (attract mode); left alone,
// it takes over the screen as a demo.

import { h, $, fmtNum, toast, modal, countTo, navigate, segmented, slider, toggle } from './ui.js';
import * as settings from './settings.js';
import { ACTIONS, QUALITIES, keyName } from './settings.js';
import { setHandler, captureKey } from './input.js';
import { api, errorText } from './api.js';
import { t, N_, locale, pickLang, setLang, onLang, lang, LANGS } from './i18n.js';
import { mountFlags, showFlags } from './flags.js';
import { framed, exitGame, canExit } from './arcade.js';
import { Audio } from './audio.js';
import { Stage } from './gfx/stage.js';
import { View2D } from './view2d.js';
import { Hud } from './hud.js';
import { Controls } from './controls.js';
import { Game, Aborted, goalText } from './game.js';
import { Films } from './film.js';
import { PAGES, statRow } from './help.js';
import { portrait, poster, alleyPic } from './art.js';
import { RULES, RULE_LIST, better } from './core/rules.js';
import { ALLEYS, ALLEY_LIST, CAST, CAST_LIST, DIFFICULTIES, DIFF_LIST } from './core/data.js';
import { LEVELS } from './core/levels.js';
import R from '../vendor/rapier.js';

const app = $('#app'), root = document.documentElement, c3 = $('#stage3d'), c2 = $('#stage2d');
const audio = new Audio();
let info = { title: 'Spare Me!', exitUrl: '', topN: 10, defaults: {} };
let profile = null, stage = null, flat = null, game, hud, controls, films;
let running = null; // promise of the game or film that is on
let mode = 'title'; // title | menu | play | demo | film
const THEMES = [['retro', N_('Retro')], ['neon', N_('Neon')], ['candy', N_('Candy')], ['ice', N_('Ice')], ['gold', N_('Gold')], ['forest', N_('Forest')], ['paper', N_('Paper')], ['contrast', N_('High contrast')]];
const TITLES = { 'Gutter Gosling': N_('Gutter Gosling'), 'Shoe Renter': N_('Shoe Renter'), 'Lane Pup': N_('Lane Pup'), 'Pin Tickler': N_('Pin Tickler'), Regular: N_('Regular'), 'Spare Collector': N_('Spare Collector'), 'Hook Artist': N_('Hook Artist'), 'Strike Beast': N_('Strike Beast'), 'Lane Legend': N_('Lane Legend'), Kingpin: N_('Kingpin') };
const S = () => settings.get();
const pick = (l) => l[Math.floor(Math.random() * l.length)];
const shuffle = (l) => l.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

/* ================================================================ start-up */

function applyLook() {
  const s = S();
  root.dataset.theme = s.theme;
  root.classList.toggle('large-text', !!s.largeText); root.classList.toggle('reduce-motion', !!s.reduceMotion); root.classList.toggle('framed', framed);
}
const coarse = matchMedia('(pointer: coarse)').matches;
const auto = { q: coarse ? 'medium' : 'high', n: 0, t: 0 };
const quality = () => S().quality || auto.q;
/** Without a choice of the player's, the quality follows the frame rate. */
function watchSpeed(dt) {
  if (S().quality || !stage || c3.hidden || document.hidden || dt > 0.6) return;
  auto.n++; auto.t += dt; if (auto.t < 4) return;
  const fps = auto.n / auto.t; auto.n = auto.t = 0;
  if (fps < 34 && auto.q !== 'low') { auto.q = auto.q === 'high' ? 'medium' : 'low'; stage.setQuality(auto.q); stage.resize(); }
}

function useView(kind) {
  let v = null;
  if (kind === '3d') { if (!stage) { try { stage = new Stage(c3, { quality: quality() }); } catch (e) { console.warn(e); toast(t('This browser cannot show 3D, so here is the 2D view.'), 'warn', 5000); kind = '2d'; } } v = stage; }
  if (kind === '2d') v = flat ||= new View2D(c2);
  c3.hidden = kind !== '3d'; c2.hidden = kind !== '2d'; root.dataset.view = kind;
  v.resize(); return v;
}
function switchView() {
  if (films?.on) return;
  const want = root.dataset.view === '3d' ? '2d' : '3d', v = useView(want);
  settings.set({ view: root.dataset.view }); game.attach(v); hud.viewName.textContent = want === '3d' ? '2D' : '3D';
}

async function boot() {
  setLang(pickLang(S().lang));
  mountFlags((l) => settings.set({ lang: l }));
  onLang(() => { if (redraw && app.childElementCount) keepScroll(redraw); });
  applyLook(); audio.volumes(S());
  settings.onChange((s, p) => {
    if ('theme' in p || 'largeText' in p || 'reduceMotion' in p) applyLook();
    if ('quality' in p && stage) { stage.setQuality(quality()); stage.resize(); }
    if ('music' in p || 'sfx' in p || 'muted' in p) audio.volumes(s);
  });
  for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, () => audio.unlock(), { passive: true });
  try {
    info = await api.info(); document.title = info.title || 'Spare Me!';
    if (!settings.has('theme') && info.defaults?.theme) settings.set({ theme: info.defaults.theme });
  } catch (e) { toast(errorText(e), 'error', 5000); }
  await Promise.all([R.init(), loadProfile(), document.fonts.load('20px "Lilita One"')]);
  hud = new Hud($('#hud-root')); hud.touch = coarse;
  const view = useView(S().view);
  controls = new Controls(c3, hud); controls.listen(c2);
  game = new Game({ view, hud, controls, audio, chooseSabotage });
  films = new Films({ game, stage, audio, root: $('#film-root') });
  Object.assign(hud.act, { menu: pause, view: switchView, oil });
  hud.viewName.textContent = root.dataset.view === '3d' ? '2D' : '3D';
  addEventListener('resize', () => { stage?.resize(); flat?.resize(); });
  addEventListener('visibilitychange', () => { if (document.hidden) { audio.sleep(true); if (mode === 'play') pause(); } else audio.sleep(false); });
  addEventListener('blur', () => { if (mode === 'play') pause(); });
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(e, touched, { passive: true, capture: true });
  let last = performance.now();
  const loop = (now) => { const dt = Math.max(0.001, (now - last) / 1000); last = now; if (stage) stage.shift = root.classList.contains('attract') && innerWidth > innerHeight ? 0.2 : 0; try { game.tick(dt); } catch (e) { console.error(e); } watchSpeed(dt); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  attract(); showTitle();
  $('#loading').classList.add('gone'); setTimeout(() => $('#loading').remove(), 600);
  setInterval(idle, 1000);
  root.dataset.ready = '1';
}

async function loadProfile() {
  const n = S().name; if (!n) { profile = null; return; }
  try { profile = await api.profile(n); } catch { profile = null; }
}

/* ================================================================ running games */

async function stop() { if (running) { films.skip(); game.abort(); try { await running; } catch { /* abandoned */ } running = null; } game.paused = false; }
async function run(o) {
  await stop();
  running = game.play(o);
  try { return await running; } catch (e) { if (!(e instanceof Aborted)) { console.error(e); toast(t('Something fell over that was not a pin. Back to the menu.'), 'error', 5000); goHome(); } return null; }
}
async function film(fn) {
  await stop();
  const back = root.dataset.view;
  if (!stage && useView('3d') !== stage) return;
  films.stage = stage; game.view = useView('3d');
  clearScreen(); mode = 'film'; root.classList.remove('attract'); hud.show(false); setHandler(filmKeys, false);
  running = fn(); try { await running; } catch (e) { if (!(e instanceof Aborted)) throw e; } finally { running = null; game.view = useView(back); }
}
function filmKeys(a) { if (a === 'menu') return films.skip(); if (a === 'confirm') return films.press(); if (a === 'music') { mute(); return true; } return false; }

const crowd = (not) => shuffle(CAST_LIST.map((c) => c.id).filter((n) => !not.includes(n)));
async function attract(demo = false) {
  root.classList.toggle('attract', !demo);
  const cast = shuffle(CAST_LIST.map((c) => c.id)).slice(0, 2), alley = demo ? pick(ALLEY_LIST).id : pick(['classic', 'classic', 'ship', 'sushi', 'viking', 'palace']);
  const rules = demo ? pick(['tenpin', 'ninepin', 'duckpin', 'candlepin', 'tenpin']) : 'tenpin';
  const r = await run({ mode: 'demo', alley, music: demo ? undefined : 'title', rules, length: RULES[rules].lengths.at(-1), difficulty: 'normal', sabotage: true, crowd: crowd(cast), players: cast.map((b) => ({ name: CAST[b].name, bowler: b, cpu: true, skill: 0.88 })) });
  if (r && (mode === 'title' || mode === 'menu' || mode === 'demo')) { await new Promise((k) => setTimeout(k, 1200)); if (mode !== 'play' && mode !== 'film') attract(mode === 'demo'); }
}
let lastTouch = performance.now();
function touched(e) { lastTouch = performance.now(); if (mode === 'demo' && e.type !== 'pointermove') { e.stopPropagation(); goHome(); } }
function idle() { const s = info.defaults?.demoSeconds ?? 60; if (mode === 'title' && s > 0 && !document.hidden && !$('#modal-root').childElementCount && performance.now() - lastTouch > s * 1000) demo(); }
function demo() { mode = 'demo'; clearScreen(); showFlags(true); app.append(h('div', { class: 'demo-tag' }, t('Demo'), h('small', {}, t('Press anything to play')))); redraw = null; setHandler(() => { goHome(); return true; }, false); attract(true); }
function goHome() { mode = 'title'; audio.music('title'); attract(); loadProfile().then(() => mode === 'title' && showTitle()); }

/* ================================================================ screens */

let redraw = null;
const keepScroll = (fn) => { const top = $('.panel-body')?.scrollTop || 0; fn(); if (top && $('.panel-body')) $('.panel-body').scrollTop = top; };
function clearScreen() { app.replaceChildren(); redraw = null; }
/** Shows a screen. back: what the back action does. */
function screen(el, back, again, cls = '') {
  const old = document.activeElement?.dataset?.key;
  app.replaceChildren(el); app.className = cls; redraw = again; showFlags(true); mode = back ? 'menu' : 'title';
  setHandler((a) => {
    if (a === 'menu' && back) { audio.sfx('click'); back(); return true; }
    if (['up', 'down', 'left', 'right'].includes(a)) {
      if (document.activeElement?.type === 'range' && (a === 'left' || a === 'right')) return false;
      if (navigate(a, app)) audio.sfx('hover'); return true;
    }
    if (a === 'confirm' && document.activeElement && app.contains(document.activeElement) && document.activeElement.type !== 'text') { document.activeElement.click(); return true; }
    if (a === 'music') { mute(); return true; } if (a === 'fullscreen') { fullscreen(); return true; } if (a === 'help' && mode === 'title') { showHelp(); return true; }
    return false;
  });
  const f = (old && el.querySelector(`[data-key="${old}"]`)) || el.querySelector('[autofocus]'); f?.focus({ preventScroll: true });
}
app.addEventListener('click', (e) => { if (e.target.closest('button')) audio.sfx('click'); });
const btn = (label, onClick, cls = '', o = {}) => h('button', { class: `btn ${cls}`, onClick, ...o }, label);
function panel(title, body, { back = showTitle, foot = null, wide = false, head = null } = {}) {
  return h('section', { class: `panel ${wide ? 'wide' : ''}` }, h('header', { class: 'panel-head' }, h('button', { class: 'icon-btn back', 'aria-label': t('Back'), onClick: back }, '←'), h('h1', {}, title), head), h('div', { class: 'panel-body' }, body), foot ? h('footer', { class: 'panel-foot' }, foot) : null);
}
function mute() { settings.set({ muted: !S().muted }); toast(S().muted ? t('Sound off') : t('Sound on')); }
function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }

function showTitle() {
  mode = 'title'; root.classList.add('attract');
  const me = CAST[S().bowler] || CAST.moose;
  const el = h('section', { class: 'title' },
    h('div', { class: 'logo', role: 'img', 'aria-label': 'Spare Me!' }, h('span', { class: 'logo-top' }, 'Spare'), h('span', { class: 'logo-bot' }, 'Me', h('i', { class: 'logo-pin' }))),
    h('p', { class: 'tagline' }, t('Bowling for animals who behave like people. Mostly.')),
    h('nav', { class: 'menu', 'aria-label': t('Main menu') },
      btn([t('Solo'), h('small', {}, t('40 levels'))], enterSolo, 'btn-primary btn-xl', { autofocus: true, 'data-key': 'solo' }),
      btn([t('Quick game'), h('small', {}, t('1–4 bowlers'))], showQuick, 'btn-xl', { 'data-key': 'quick' }),
      btn([t('Cup night'), h('small', {}, t('3 matches'))], showCup, 'btn-xl', { 'data-key': 'cup' }),
      h('div', { class: 'menu-small' }, btn(t('Top 10'), showScores), btn(t('How to play'), () => showHelp()), btn(t('Settings'), () => showSettings()), btn(t('Demo'), demo), btn(t('Films'), showFilms), canExit(info.exitUrl) ? btn(framed ? t('Back to the arcade') : t('Exit'), () => exitGame(info.exitUrl)) : null)),
    h('button', { class: 'me', 'data-key': 'me', onClick: () => chooseBowler(S().bowler, (b) => { settings.set({ bowler: b }); showTitle(); }) }, h('img', { src: portrait(me.id), alt: '' }), h('span', {}, h('b', {}, S().name || me.name), h('small', {}, profile ? `${t(TITLES[profile.title] || profile.title)} · ${t('level {n}', { n: profile.level })}` : t('Change bowler')), profile ? h('i', { class: 'xp' }, h('i', { style: { width: `${Math.round((100 * (profile.xp - profile.levelXp)) / Math.max(1, profile.nextXp - profile.levelXp))}%` } })) : null)));
  screen(el, null, showTitle, 'on-title');
}

/* --- asking for things ------------------------------------------------------- */

function askName() {
  return new Promise((ok) => {
    let v = S().name; let done = false;
    const go = (close) => { v = v.trim().slice(0, 16); if (!v) return; done = true; settings.set({ name: v }); close(); loadProfile(); ok(v); };
    const m = modal({ onClose: () => done || ok(null) }, () => ({ title: t('Who is bowling?'), body: [h('p', {}, t('Your name goes on the score sheet and the top list.')), h('input', { class: 'input', type: 'text', maxlength: 16, value: v, autofocus: true, autocomplete: 'off', 'aria-label': t('Name'), onInput: (e) => (v = e.target.value), onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(m.close); } } })], actions: [{ label: t('Lace up the shoes'), primary: true, onClick: go }] }));
  });
}
function chooseBowler(cur, done, taken = []) {
  let sel = cur;
  const show = () => { const c = CAST[sel]; return h('div', { class: 'who-big' }, h('img', { src: poster(c.id), alt: '' }), h('div', {}, h('h3', {}, c.name), h('p', { class: 'muted' }, t(c.title)), h('p', {}, t(c.bio)), h('p', { class: 'quote' }, `“${t(c.line)}”`), statRow(c))); };
  modal({ className: 'modal-wide' }, () => {
    const big = h('div', {}, show());
    const grid = h('div', { class: 'cast-grid' }, CAST_LIST.map((c) => h('button', { class: `cast ${c.id === sel ? 'on' : ''}`, disabled: taken.includes(c.id) && c.id !== cur, 'aria-label': c.name, onClick: (e) => { sel = c.id; audio.voice(c.id); for (const b of grid.children) b.classList.toggle('on', b === e.currentTarget); big.replaceChildren(show()); } }, h('img', { src: portrait(c.id), alt: '' }), h('span', {}, c.name))));
    return { title: t('Choose your bowler'), body: [big, grid], actions: [{ label: t('That is me'), primary: true, onClick: (close) => { close(); done(sel); } }] };
  });
}
function chooseSabotage(list, victim) {
  return new Promise((ok) => {
    if (mode !== 'play') { ok(null); return; }
    let id = null;
    const m = modal({ className: 'modal-sab', onClose: () => ok(id) }, () => ({ title: t('Strike! Be a nuisance.'), body: [h('p', { class: 'center' }, t('What should {name} find on the lane?', { name: victim.name })), h('div', { class: 'sab-grid' }, list.map((s, i) => h('button', { class: 'sab', autofocus: i === 0, onClick: (e) => { id = s.id; audio.sfx('sabotage'); e.stopPropagation(); m.close(); } }, h('b', { class: `sab-pic sab-${s.id}` }, s.icon), h('span', {}, t(s.name)), h('small', {}, t(s.text)))))], actions: [{ label: t('I am above such things') }] }));
  });
}

/* --- quick game --------------------------------------------------------------- */

let setup = null;
function freshSetup() {
  const d = info.defaults || {}, l = S().lastSetup || {};
  const s = { rules: l.rules || d.rules || 'tenpin', alley: l.alley || d.alley || 'classic', difficulty: l.difficulty || d.difficulty || 'normal', length: l.length || d.length || 10, players: l.players?.length ? l.players : [{ kind: 'cpu', bowler: S().bowler === 'raccoon' ? 'duck' : 'raccoon' }] };
  if (!RULES[s.rules]) s.rules = 'tenpin'; if (!ALLEYS[s.alley]) s.alley = 'classic'; if (!DIFFICULTIES[s.difficulty]) s.difficulty = 'normal';
  return s;
}
const diffSeg = (v, fn) => segmented(DIFF_LIST.map((d) => ({ value: d.id, label: t(d.name), sub: `×${d.mult}` })), v, fn, 'seg-diff');
function showQuick() {
  setup ||= freshSetup(); const s = setup, r = RULES[s.rules];
  if (!r.lengths.includes(s.length)) s.length = r.lengths[0];
  s.players = s.players.filter((p) => p.bowler !== S().bowler);
  const taken = [S().bowler, ...s.players.map((p) => p.bowler)], next = () => CAST_LIST.map((c) => c.id).find((c) => !taken.includes(c));
  const again = () => keepScroll(showQuick);
  const body = [
    h('h2', {}, t('Rules')),
    h('div', { class: 'cards rules' }, RULE_LIST.map((x) => h('button', { class: `card ${x.id === s.rules ? 'on' : ''}`, 'data-key': `r-${x.id}`, onClick: () => { s.rules = x.id; s.length = x.lengths[0]; again(); } }, h('b', {}, t(x.name)), h('small', {}, t(x.blurb))))),
    h('div', { class: 'two' }, h('div', {}, h('h2', {}, r.scoring === 'sum' ? t('Throws') : t('Frames')), segmented(r.lengths.map((n) => ({ value: n, label: String(n) })), s.length, (n) => (s.length = n))), h('div', {}, h('h2', {}, t('Difficulty')), diffSeg(s.difficulty, (d) => (s.difficulty = d)))),
    h('h2', {}, t('Alley')),
    h('div', { class: 'cards alleys' }, ALLEY_LIST.map((a) => h('button', { class: `card alley ${a.id === s.alley ? 'on' : ''}`, 'data-key': `a-${a.id}`, onClick: () => { s.alley = a.id; again(); } }, h('img', { src: alleyPic(a.id), alt: '' }), h('b', {}, t(a.name)), h('small', {}, t(a.quirk))))),
    h('h2', {}, t('Bowlers')),
    h('div', { class: 'players' },
      h('div', { class: 'player' }, h('button', { class: 'face', 'aria-label': t('Change bowler'), onClick: () => chooseBowler(S().bowler, (b) => { settings.set({ bowler: b }); again(); }, taken) }, h('img', { src: portrait(S().bowler), alt: '' })), h('b', {}, S().name || t('You')), h('small', {}, t('You'))),
      s.players.map((p, i) => h('div', { class: 'player' }, h('button', { class: 'face', 'aria-label': t('Change bowler'), onClick: () => chooseBowler(p.bowler, (b) => { p.bowler = b; again(); }, taken) }, h('img', { src: portrait(p.bowler), alt: '' })), h('b', {}, p.kind === 'cpu' ? CAST[p.bowler].name : t('Friend {n}', { n: s.players.slice(0, i + 1).filter((q) => q.kind !== 'cpu').length })), h('div', { class: 'mini' }, btn(p.kind === 'cpu' ? t('Computer') : t('Human'), () => { p.kind = p.kind === 'cpu' ? 'human' : 'cpu'; again(); }, 'btn-small', { 'data-key': `k-${i}` }), btn('×', () => { s.players.splice(i, 1); again(); }, 'btn-small btn-danger', { 'aria-label': t('Remove') })))),
      s.players.length < 3 ? h('div', { class: 'player add' }, btn(t('+ Computer'), () => { s.players.push({ kind: 'cpu', bowler: next() }); again(); }, '', { 'data-key': 'add-c' }), btn(t('+ Friend'), () => { s.players.push({ kind: 'human', bowler: next() }); again(); }, '', { 'data-key': 'add-f' })) : null),
  ];
  screen(panel(t('Quick game'), body, { wide: true, foot: [btn(t('Bowl!'), startQuick, 'btn-primary btn-xl', { autofocus: true, 'data-key': 'go' })] }), showTitle, showQuick);
}
const cpuSkill = (d, plus = 0) => Math.min(1, DIFFICULTIES[d].skill + plus + (Math.random() - 0.5) * 0.08);

async function startQuick() {
  const name = S().name || (await askName()); if (!name) return;
  settings.set({ lastSetup: setup });
  const s = setup; let n = 0;
  const players = [{ name, bowler: S().bowler }, ...s.players.map((p) => (p.kind === 'cpu' ? { name: CAST[p.bowler].name, bowler: p.bowler, cpu: true, skill: cpuSkill(s.difficulty) } : { name: t('Friend {n}', { n: ++n }), bowler: p.bowler }))];
  const o = { mode: 'quick', rules: s.rules, alley: s.alley, difficulty: s.difficulty, length: s.length, players, sabotage: players.length > 1, crowd: crowd(players.map((p) => p.bowler)) };
  const g = await register({ name, mode: 'quick', rules: s.rules, difficulty: s.difficulty, alley: s.alley, length: s.length, bowler: S().bowler, rivals: players.filter((p) => p.cpu).length });
  toPlay(); const r = await run(o); if (!r) return;
  const me = r.players[0], won = players.length > 1 && r.winner === me;
  const v = await report(g, { rounds: [me.rolls], won }, name, s.difficulty);
  showResult({ title: players.length === 1 ? t('Game over') : r.winner ? t('{name} wins!', { name: r.winner.name }) : t('It is a tie!'), good: players.length === 1 || !r.winner || !r.winner.cpu, hero: (r.winner || me).bowler, players: r.players, rules: RULES[s.rules], v, again: startQuick, back: showQuick });
}

/* --- talking to the server ------------------------------------------------------- */

async function register(setupData) { try { return await api.create(setupData); } catch (e) { toast(t('This game will not count: {why}', { why: errorText(e) }), 'warn', 4500); return null; } }
async function report(g, data, name, difficulty) {
  if (!g) return null;
  try {
    const v = await api.finish(g.id, data);
    if (v.result.points > 0) { const q = await api.submit(g.id, name, v.result.points, difficulty); v.rank = q.rank; profile = q.player || v.player; } else profile = v.player || profile;
    return v;
  } catch (e) { toast(errorText(e), 'error', 5000); return null; }
}
function toPlay() { clearScreen(); mode = 'play'; root.classList.remove('attract'); showFlags(true); setHandler(playKeys, false); }
function playKeys(a) {
  switch (a) {
    case 'confirm': if (game.replay) { game.skip = true; return true; } return controls.press();
    case 'undo': return controls.undo();
    case 'menu': pause(); return true;
    case 'view': switchView(); return true;
    case 'oil': oil(); return true;
    case 'help': pause(true); return true;
    case 'music': mute(); return true;
    case 'fullscreen': fullscreen(); return true;
    case 'left': case 'right': case 'speed': return true;
    default: return false;
  }
}
function oil() { game.oil = !game.oil; game.view.showOil(game.oil ? 1 : 0); }

/* --- pause ------------------------------------------------------------------------ */

let pausing = null, restart = null, leave = null;
function pause(help) {
  if (mode !== 'play' || pausing) return;
  game.paused = true; audio.roll(0); let act = null;
  pausing = modal({ className: 'modal-pause', onClose: () => { pausing = null; if (act) act(); else { game.paused = false; setHandler(playKeys, false); } } }, () => ({
    title: t('Shoe break'), body: h('p', { class: 'muted' }, t('The pins are holding their breath.')),
    actions: [{ label: t('Carry on'), primary: true },
      { label: t('How to play'), onClick: () => helpModal() },
      { label: S().muted ? t('Sound on') : t('Sound off'), onClick: () => { mute(); pausing.relabel(); } },
      ...(restart ? [{ label: t('Start again'), onClick: (c) => { act = async () => { await stop(); restart(); }; c(); } }] : []),
      { label: t('Leave the game'), className: 'btn-danger', onClick: (c) => { act = async () => { await stop(); hud.show(false); const l = leave; goHome(); if (l) { mode = 'menu'; l(); } }; c(); } }] }));
  if (help === true) helpModal();
}
function helpModal() { let id = PAGES[1].id; const m = modal({ className: 'modal-wide' }, () => ({ title: t('How to play'), body: [segmented(PAGES.map((p) => ({ value: p.id, label: t(p.name) })), id, (v) => { id = v; m.relabel(); }, 'seg-tabs'), h('div', { class: 'help' }, PAGES.find((p) => p.id === id).body())], actions: [{ label: t('Close'), primary: true }] })); }

/* --- solo -------------------------------------------------------------------------- */

let soloDiff = null;
/** The first visit starts with the intro film. */
async function enterSolo() {
  if (S().films && stage && !S().seen.intro) { settings.set({ seen: { ...S().seen, intro: 1 } }); await film(() => films.intro()); mode = 'menu'; attract(); }
  showSolo();
}
const soloStars = (d, id) => profile?.solo?.[d]?.[id]?.stars || 0;
function showSolo() {
  soloDiff ||= S().lastSetup?.solo || info.defaults?.difficulty || 'normal';
  const d = soloDiff, open = (id) => id === 1 || soloStars(d, id - 1) > 0, first = LEVELS.find((l) => open(l.id) && !soloStars(d, l.id)) || LEVELS[0];
  const total = LEVELS.reduce((a, l) => a + soloStars(d, l.id), 0);
  const body = [diffSeg(d, (x) => { soloDiff = x; keepScroll(showSolo); }),
    ...ALLEY_LIST.map((a) => h('section', { class: 'world', style: { backgroundImage: `linear-gradient(90deg, #0009, #0003), url(${alleyPic(a.id)})` } }, h('h2', {}, t(a.name)), h('div', { class: 'levels' }, LEVELS.filter((l) => l.alley === a.id).map((l) => { const n = soloStars(d, l.id), ok = open(l.id); return h('button', { class: `level ${l.goal === 'boss' ? 'boss' : ''} ${n ? 'done' : ''}`, disabled: !ok, autofocus: l === first, 'data-key': `l-${l.id}`, onClick: () => showLevel(l) }, l.goal === 'boss' ? h('img', { src: portrait(l.rival), alt: '' }) : h('b', {}, l.id), h('span', {}, t(l.title)), starRow(n)); }))))];
  screen(panel(t('Solo'), body, { wide: true, head: h('span', { class: 'star-total' }, h('i', { class: 'star on' }), `${total} / ${LEVELS.length * 3}`) }), showTitle, showSolo);
  const f = document.activeElement; if (f?.classList.contains('level')) f.scrollIntoView({ block: 'center' });
}
const starRow = (n) => h('span', { class: 'star-row', role: 'img', 'aria-label': t('{n} stars', { n }) }, [1, 2, 3].map((i) => h('i', { class: `star ${i <= n ? 'on' : ''}` })));
function rackPic(l) { return h('div', { class: 'rack-pic' }, l.pins.map((p) => h('i', { class: p.special || '', style: { left: `${50 + p.x * 80}%`, top: `${84 + p.z * 80}%` } }))); }
function showLevel(l) {
  const boss = l.goal === 'boss', balls = boss ? 0 : Math.max(1, l.balls + DIFFICULTIES[soloDiff].extra);
  modal({ className: 'modal-level' }, () => ({ title: `${l.id}. ${t(l.title)}`, body: [
    h('div', { class: 'level-info' }, boss ? h('img', { class: 'rival', src: poster(l.rival), alt: '' }) : rackPic(l), h('div', {}, h('p', { class: 'goal-line' }, goalText(l)), boss ? h('p', {}, t('{rules}, {n} frames', { rules: t(RULES[l.rules].name), n: l.frames })) : h('p', {}, balls === 1 ? t('1 ball') : t('{n} balls', { n: balls })), h('p', { class: 'muted' }, t(l.hint)), starRow(soloStars(soloDiff, l.id))))],
  actions: [{ label: t('Bowl!'), primary: true, onClick: (c) => { c(); startLevel(l); } }] }));
}
async function startLevel(l) {
  const name = S().name || (await askName()); if (!name) return;
  const d = soloDiff, boss = l.goal === 'boss'; settings.set({ lastSetup: { ...(S().lastSetup || {}), solo: d } });
  const g = await register({ name, mode: 'solo', rules: l.rules || 'tenpin', difficulty: d, alley: l.alley, length: l.frames || 0, level: l.id, bowler: S().bowler, rivals: boss ? 1 : 0 });
  restart = () => startLevel(l); leave = showSolo;
  if (boss && S().films && !S().seen[`${l.id}-${d}`] && S().bowler !== l.rival) { await film(() => films.rival(l, S().bowler)); settings.set({ seen: { ...S().seen, [`${l.id}-${d}`]: 1 } }); }
  const players = [{ name, bowler: S().bowler }]; if (boss) players.push({ name: CAST[l.rival].name, bowler: l.rival, cpu: true, skill: cpuSkill(d, (l.id - 20) * 0.003) });
  toPlay();
  const r = await run({ mode: 'solo', level: l, alley: l.alley, difficulty: d, rules: l.rules || 'tenpin', length: l.frames || 1, players, sabotage: boss, crowd: crowd(players.map((p) => p.bowler)) }); if (!r) return;
  const won = boss ? r.winner === r.players[0] : r.done;
  const v = await report(g, boss ? { rounds: [r.players[0].rolls], won, rival: r.players[1].scorer.total } : { throws: r.throws, pins: r.pins, done: r.done }, name, d);
  await loadProfile();
  if (l.id === 40 && won && S().films) { await film(() => films.ending(S().bowler)); mode = 'menu'; }
  const next = LEVELS[l.id];
  showResult({ title: won ? (boss ? t('{name} is beaten!', { name: CAST[l.rival].name }) : t('Level cleared!')) : boss ? t('{name} wins!', { name: CAST[l.rival].name }) : t('Not this time'), good: won, hero: won ? S().bowler : boss ? l.rival : S().bowler, players: boss ? r.players : null, rules: boss ? RULES[l.rules] : null, v, stars: v?.result.stars ?? 0,
    again: () => startLevel(l), next: won && next ? () => { mode = 'menu'; showSolo(); showLevel(next); } : null, back: showSolo });
}

/* --- the cup --------------------------------------------------------------------------- */

let cup = null;
function showCup() {
  cup ||= { difficulty: info.defaults?.difficulty || 'normal' };
  if (!cup.field) {
    const body = [h('p', { class: 'lead' }, t('Eight bowlers, one cup, three frames a match. Lose once and you are on the bench with the nachos.')), h('h2', {}, t('Difficulty')), diffSeg(cup.difficulty, (d) => (cup.difficulty = d)), h('div', { class: 'cup-crowd' }, CAST_LIST.slice(0, 8).map((c) => h('img', { src: portrait(c.id, 'happy'), alt: '' })))];
    screen(panel(t('Cup night'), body, { foot: [btn(t('Draw the matches'), async () => {
      const name = S().name || (await askName()); if (!name) return;
      cup.field = [S().bowler, ...crowd([S().bowler]).slice(0, 7)]; cup.rounds = [cup.field]; cup.rolls = []; cup.name = name;
      cup.alleys = shuffle(ALLEY_LIST.map((a) => a.id)).slice(0, 3);
      cup.g = await register({ name, mode: 'cup', rules: 'cup', difficulty: cup.difficulty, alley: cup.alleys[0], length: 3, bowler: S().bowler, rivals: 1 }); showCup();
    }, 'btn-primary btn-xl', { autofocus: true })] }), showTitle, showCup); return;
  }
  const n = cup.rounds.length - 1, rival = cup.rounds[n][1], names = [N_('Quarter-final'), N_('Semi-final'), N_('Final')];
  const col = (r) => h('div', { class: 'cup-col' }, h('h3', {}, r < 3 ? t(names[r]) : t('Winner')), Array.from({ length: 8 >> r }, (_, i) => { const b = cup.rounds[r]?.[i]; return h('div', { class: `slot ${b === cup.field[0] ? 'me' : ''} ${b && cup.rounds[r + 1] && !cup.rounds[r + 1].includes(b) ? 'out' : ''}` }, b ? [h('img', { src: portrait(b), alt: '' }), h('span', {}, b === cup.field[0] ? cup.name : CAST[b].name)] : '…'); }));
  screen(panel(t('Cup night'), [h('div', { class: 'bracket' }, [0, 1, 2, 3].map(col)), h('p', { class: 'lead center' }, t('{round}: you against {name} at {alley}', { round: t(names[n]), name: CAST[rival].name, alley: t(ALLEYS[cup.alleys[n]].name) }))], { wide: true, back: () => { cup = null; showTitle(); }, foot: [btn(t('Bowl!'), playCup, 'btn-primary btn-xl', { autofocus: true })] }), () => { cup = null; showTitle(); }, showCup);
}
async function playCup() {
  const c = cup, n = c.rounds.length - 1, rival = c.rounds[n][1], d = c.difficulty;
  restart = null; leave = () => { cup = null; showTitle(); };
  toPlay();
  let r;
  for (;;) { // a tie is bowled again
    r = await run({ mode: 'cup', rules: 'cup', alley: c.alleys[n], length: 3, difficulty: d, sabotage: true, crowd: crowd([c.field[0], rival]), players: [{ name: c.name, bowler: c.field[0] }, { name: CAST[rival].name, bowler: rival, cpu: true, skill: cpuSkill(d, (n - 1) * 0.08) }] });
    if (!r) return; if (r.winner) break; toast(t('A tie! Bowl it again.'), 'warn', 3000);
  }
  const me = r.players[0], won = r.winner === me; c.rolls.push(me.rolls);
  const now = c.rounds[n], next = [won ? now[0] : now[1]]; for (let i = 2; i < now.length; i += 2) next.push(pick([now[i], now[i + 1]]));
  c.rounds.push(next); mode = 'menu';
  if (won && n < 2) { audio.sfx('win'); hud.show(false); showCup(); return; }
  const v = await report(c.g, { rounds: c.rolls, won }, c.name, d); cup = null;
  showResult({ title: won ? t('The cup is yours!') : t('Out of the cup'), good: won, hero: won ? c.field[0] : rival, players: r.players, rules: RULES.cup, v, cup: won, again: showCup, back: showTitle });
}

/* --- results ----------------------------------------------------------------------------- */

function showResult(o) {
  mode = 'menu'; hud.show(false); restart = leave = null;
  audio.sfx(o.good ? 'win' : 'lose'); if (o.good) audio.crowd('cheer', 0.7);
  const draw = () => {
    const v = o.v, pts = h('b', { class: 'points' }, '0');
    if (v) countTo(pts, v.result.points, 1200);
    const list = o.players && [...o.players].sort((a, b) => (better(o.rules, a.scorer.total, b.scorer.total) ? -1 : 1));
    const el = h('section', { class: `panel result ${o.good ? 'good' : 'bad'}` }, h('div', { class: 'hero' }, h('img', { src: poster(o.hero), alt: '' }), o.cup ? h('i', { class: 'trophy' }, '🏆') : null), h('div', { class: 'result-body' }, h('h1', {}, o.title),
      o.stars !== undefined ? h('div', { class: 'big-stars' }, [1, 2, 3].map((i) => h('i', { class: `star ${i <= o.stars ? 'on' : ''}`, style: { animationDelay: `${i * 0.25}s` } }))) : null,
      list ? h('ol', { class: 'final' }, list.map((p) => h('li', {}, h('img', { src: portrait(p.bowler, p === list[0] ? 'happy' : 'sad'), alt: '' }), h('span', {}, p.name), h('b', {}, p.scorer.total)))) : null,
      v ? h('div', { class: 'score-box' }, h('span', {}, t('Points')), pts, v.rank > 0 && v.rank <= (info.topN || 10) ? h('em', {}, t('Number {n} on the top list!', { n: v.rank })) : null, v.record ? h('em', {}, t('Personal best!')) : null, v.levelUp ? h('em', {}, t('You are now level {n}: {title}', { n: profile?.level ?? 1, title: t(TITLES[profile?.title] || '') })) : null) : null,
      h('div', { class: 'result-actions' }, o.next ? btn(t('Next level'), o.next, 'btn-primary', { autofocus: true }) : null, btn(t('Again'), o.again, o.next ? '' : 'btn-primary', { autofocus: !o.next }), btn(t('Back'), () => { goQuiet(); o.back(); }))));
    screen(el, () => { goQuiet(); o.back(); }, draw, 'on-result');
  };
  draw();
}
function goQuiet() { mode = 'menu'; attract(); }

/* --- top 10, films, settings, help ---------------------------------------------------------- */

let scoreDiff = 'all';
async function showScores() {
  const box = h('div', { class: 'score-list' }, h('p', { class: 'muted center' }, '…'));
  screen(panel(t('Top 10'), [segmented([{ value: 'all', label: t('All') }, ...DIFF_LIST.map((d) => ({ value: d.id, label: t(d.name) }))], scoreDiff, (d) => { scoreDiff = d; showScores(); }, 'seg-tabs'), box], {}), showTitle, showScores);
  try {
    const { entries } = await api.scores(scoreDiff), names = { quick: t('Quick game'), solo: t('Solo'), cup: t('Cup night') };
    box.replaceChildren(entries?.length ? h('ol', { class: 'top' }, entries.map((e, i) => h('li', { class: e.name === S().name ? 'me' : '' }, h('i', {}, i + 1), h('img', { src: portrait(CAST[e.bowler] ? e.bowler : 'moose', i ? 'calm' : 'happy'), alt: '' }), h('span', {}, h('b', {}, e.name), h('small', {}, [names[e.mode], e.mode === 'solo' ? t('{n} stars', { n: e.stars }) : `${t(RULES[e.rules]?.name || '')}${e.total ? ` ${e.total}` : ''}`, t(DIFFICULTIES[e.difficulty]?.name || ''), new Date(e.date).toLocaleDateString(locale())].filter(Boolean).join(' · '))), h('strong', {}, fmtNum(e.score))))) : h('p', { class: 'lead center' }, t('Nobody yet. The first strike could be yours.')));
  } catch (e) { box.replaceChildren(h('p', { class: 'center' }, errorText(e))); }
}
function showFilms() {
  const beaten = (id) => DIFF_LIST.some((d) => soloStars(d.id, id)), play = (fn) => async () => { await film(fn); goHome(); };
  const card = (img, title, ok, fn) => h('button', { class: 'card alley', disabled: !ok, onClick: play(fn) }, h('img', { src: img, alt: '' }), h('b', {}, ok ? title : '???'), h('small', {}, ok ? '' : t('Win the solo level to see it')));
  const bosses = LEVELS.filter((l) => l.goal === 'boss');
  screen(panel(t('Films'), h('div', { class: 'cards alleys' }, card(alleyPic('classic'), t('The league'), true, () => films.intro()), bosses.map((l, i) => card(alleyPic(l.alley), t('Meet {name}', { name: CAST[l.rival].name }), i === 0 || beaten(l.id - 1), () => films.rival(l, S().bowler === l.rival ? 'moose' : S().bowler))), card(alleyPic('palace'), t('The end'), beaten(40), () => films.ending(S().bowler))), { wide: true }), showTitle, showFilms);
}
let setTab = 'game';
function showSettings() {
  const s = S(), put = (k) => (v) => settings.set({ [k]: v }), again = () => keepScroll(showSettings);
  const tabs = {
    game: () => [h('label', { class: 'field' }, t('Name'), h('input', { class: 'input', type: 'text', maxlength: 16, value: s.name, onChange: (e) => { settings.set({ name: e.target.value.trim() }); loadProfile(); } })),
      h('h2', {}, t('Language')), segmented(Object.entries(LANGS).map(([value, label]) => ({ value, label })), lang(), (l) => { settings.set({ lang: l }); setLang(l); }),
      h('h2', {}, t('Aiming line')), segmented([{ value: 'auto', label: t('By difficulty') }, { value: 'full', label: t('Always full') }, { value: 'off', label: t('Off') }], s.guide, put('guide')),
      slider({ min: 0.5, max: 1.5, value: s.meterSpeed, label: t('Meter speed'), onInput: put('meterSpeed') }),
      h('div', { class: 'toggles' }, toggle(t('Pins with personality'), s.antics, put('antics'), t('They duck, faint and run away')), toggle(t('Sabotage'), s.sabotage, put('sabotage'), t('A strike lets you trouble the next player')), toggle(t('Strike replays'), s.replays, put('replays')), toggle(t('Films'), s.films, put('films')), toggle(t('Speech bubbles'), s.quips, put('quips')))],
    look: () => [h('h2', {}, t('Theme')), h('div', { class: 'swatches' }, THEMES.map(([id, n]) => h('button', { class: `swatch sw-${id} ${s.theme === id ? 'on' : ''}`, 'data-key': `t-${id}`, onClick: () => { settings.set({ theme: id }); again(); } }, h('i'), h('i'), h('i'), h('span', {}, t(n))))),
      h('h2', {}, t('View')), segmented([{ value: '3d', label: '3D' }, { value: '2d', label: '2D' }], root.dataset.view, () => switchView()),
      h('h2', {}, t('Graphics')), segmented([{ value: '', label: t('Automatic') }, ...QUALITIES.map((q) => ({ value: q.value, label: t(q.label), hint: q.hint && t(q.hint) }))], s.quality, put('quality')),
      h('h2', {}, t('Your ball')), h('div', { class: 'balls-pick' }, ['', '#e0202f', '#ff8a2a', '#ffd23f', '#38b04a', '#25c8ff', '#1f5fd0', '#8a3cff', '#ff4f9a', '#f4f4f8', '#15171c'].map((c) => h('button', { class: `ball-dot ${s.ball === c ? 'on' : ''} ${c ? '' : 'own'}`, vars: { '--c': c || CAST[s.bowler].ball }, 'aria-label': c || t('The bowler’s own'), title: c || t('The bowler’s own'), onClick: () => { settings.set({ ball: c }); again(); } }))),
      h('h2', {}, t('Pin costumes')), segmented([{ value: 'venue', label: t('By alley') }, ...ALLEY_LIST.map((a) => ({ value: a.id, label: t({ classic: N_('Classic'), ship: N_('Sailors'), ice: N_('Knitwear'), moon: N_('Astronauts'), viking: N_('Vikings'), sushi: N_('Sushi chefs'), haunted: N_('Witches'), palace: N_('Royalty') }[a.id]) }))], s.pins, put('pins')),
      h('div', { class: 'toggles' }, toggle(t('Pin camera'), s.pinCam, put('pinCam'), t('A small picture of the pins while you aim')), toggle(t('Large text'), s.largeText, put('largeText')), toggle(t('Less motion'), s.reduceMotion, put('reduceMotion'), t('No shaking, slow motion or replays')))],
    sound: () => [slider({ value: s.music, label: t('Music'), onInput: put('music') }), slider({ value: s.sfx, label: t('Effects'), onInput: (v) => { settings.set({ sfx: v }); audio.sfx('drop'); } }), toggle(t('Sound off'), s.muted, put('muted')),
      h('h2', {}, t('Listen to the house bands')), h('div', { class: 'jukebox' }, ALLEY_LIST.map((a) => btn(t(a.name), () => audio.music(a.id, 1 + Math.floor(Math.random() * 40)))))],
    keys: () => [h('div', { class: 'keymap' }, ACTIONS.map((a) => h('div', { class: 'keyrow' }, h('span', {}, t(a.label)), [0, 1].map((i) => h('button', { class: 'btn btn-key', 'data-key': `k-${a.id}-${i}`, onClick: async (e) => { const b = e.currentTarget; b.textContent = t('Press a key…'); b.classList.add('wait'); const code = await captureKey(); if (code) { const keys = Object.fromEntries(Object.entries(S().keys).map(([k, l]) => [k, l.filter((c) => c !== code || (k !== a.id && !clash(k, a.id)))])); keys[a.id] = [...keys[a.id]]; keys[a.id][i] = code; keys[a.id] = keys[a.id].filter(Boolean); settings.set({ keys }); } again(); } }, keyName(s.keys[a.id][i])))))), btn(t('Standard keys'), () => { settings.resetKeys(); again(); }, 'btn-ghost')],
  };
  screen(panel(t('Settings'), [segmented([{ value: 'game', label: t('Game') }, { value: 'look', label: t('Looks') }, { value: 'sound', label: t('Sound') }, { value: 'keys', label: t('Keys') }], setTab, (v) => { setTab = v; showSettings(); }, 'seg-tabs'), ...tabs[setTab]()], {}), showTitle, showSettings);
}
/** Two actions that are never live at the same time may share a key. */
const clash = (a, b) => ['up', 'down'].includes(a) === ['up', 'down'].includes(b);
let helpTab = 'game';
function showHelp() { screen(panel(t('How to play'), [segmented(PAGES.map((p) => ({ value: p.id, label: t(p.name) })), helpTab, (v) => { helpTab = v; showHelp(); }, 'seg-tabs'), h('div', { class: 'help' }, PAGES.find((p) => p.id === helpTab).body())], { wide: true }), showTitle, showHelp); }

// for the browser tests and the screenshot tool
window.spareme = { get game() { return game; }, get stage() { return stage; }, controls: () => controls, films: () => films, audio };
boot().catch((e) => { console.error(e); $('#loading p').textContent = String(e.message || e); });
