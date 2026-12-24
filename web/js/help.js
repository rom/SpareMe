// The built-in help. Each page returns DOM nodes in the current language.

import { h } from './ui.js';
import { t, N_ } from './i18n.js';
import { RULE_LIST } from './core/rules.js';
import { ALLEY_LIST, CAST_LIST, DIFF_LIST, SAB_LIST } from './core/data.js';
import { OILS } from './core/specs.js';
import { ACTIONS, keyName, get } from './settings.js';
import { portrait, alleyPic } from './art.js';

const P = (...x) => x.map((s) => h('p', {}, s));
const L = (rows) => h('dl', { class: 'defs' }, rows.map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
const H = (s) => h('h3', {}, s);
export const stars = (n) => h('span', { class: 'stat-dots', role: 'img', 'aria-label': `${n}/5` }, Array.from({ length: 5 }, (_, i) => h('i', { class: i < n ? 'on' : '' })));

export const PAGES = [
  { id: 'game', name: N_('The game'), body: () => [
    ...P(t('Roll a ball at ten pins. Knock them all down. That is the whole sport; everything else is shoes.'),
      t('In this league the bowlers are animals and the pins have opinions. They duck, faint, hold hands or make a run for it, and the last one standing gets very smug.')),
    H(t('Ways to play')),
    L([[t('Quick game'), t('Pick rules, alley and difficulty. One to four bowlers: you, friends on the same screen and computer players.')],
      [t('Solo'), t('Forty levels in eight alleys: trick shots, impossible splits and a boss at the end of every alley.')],
      [t('Cup night'), t('Eight bowlers, three matches of three frames. Lose one and you are out.')],
      [t('Demo'), t('Lean back and watch the computer play. Starts by itself when nobody touches anything.')]]),
    H(t('Difficulty')),
    L(DIFF_LIST.map((d) => [t(d.name), t('Points × {n}', { n: d.mult }) + '. ' + { 'super-easy': t('Bumpers, slow meters and an aim that mostly aims itself.'), easy: t('Slow meters, a full aiming line and a friendly nudge.'), normal: t('A little help with the aim.'), hard: t('No help. Faster meters and a shorter aiming line.'), 'super-hard': t('Quick meters, clever rivals, restless pins.'), insane: t('Blink and the meter is gone. Half the pins misbehave.') }[d.id]]))] },
  { id: 'throw', name: N_('Throwing'), body: () => [
    H(t('With a finger or the mouse')),
    ...P(t('Drag sideways to step along the foul line. Then flick up the screen: the direction is your aim, the speed is your power, and a curved flick puts spin on the ball.')),
    H(t('With one button')),
    ...P(t('Step with left and right. Then press three times: the first press stops the aiming arrow, the second stops the power, and the third stops the spin and bowls.'), t('Pressed too early? Start the throw over with {key} before the third press.', { key: keyName(get().keys.undo[0]) })),
    H(t('Spin and oil')),
    ...P(t('The front of the lane is oiled, so a spinning ball skids at first and hooks when it reaches the dry boards near the pins. More oil means a later hook; no oil means it hooks at once.'),
      t('A straight ball at the head pin looks tidy and leaves nasty splits. Aim for the pocket, just beside the head pin, and let the ball curve into it.')),
    L(Object.values(OILS).map((o) => [t(o.name), t(o.text)])),
    ...P(t('Press {key} to see where the oil lies.', { key: keyName(get().keys.oil[0]) }))] },
  { id: 'rules', name: N_('Rule sets'), body: () => [
    H(t('Scoring in ten-pin')),
    ...P(t('A frame is two balls. All ten with the first is a strike: ten plus your next two balls. All ten with both is a spare: ten plus your next ball. The last frame gives you the extra balls at once. A perfect game is 300.')),
    L(RULE_LIST.map((r) => [t(r.name), t(r.blurb) + ' ' + t('Lengths: {list}.', { list: r.lengths.join(', ') })]))] },
  { id: 'alleys', name: N_('Alleys'), body: () => ALLEY_LIST.map((a) => h('div', { class: 'help-row' }, h('img', { src: alleyPic(a.id), alt: '', loading: 'lazy' }), h('div', {}, H(t(a.name)), h('p', {}, t(a.quirk))))) },
  { id: 'pins', name: N_('Pins and mischief'), body: () => [
    H(t('Pins with personality')),
    L([[t('Duckers'), t('squat when the ball comes. A low pin is still a pin; aim well and it falls.')], [t('Runners'), t('leave their spot at the last moment.')], [t('Fainters'), t('keel over from the excitement. It counts.')], [t('Hand-holders'), t('stand in pairs. Take one and the other often follows.')], [t('The last one'), t('is insufferable. Bowl it over.')]]),
    ...P(t('Purists can switch the antics off in the settings.')),
    H(t('Sabotage')),
    ...P(t('With two or more bowlers, a strike lets you pick one of three nuisances for the next player’s turn.')),
    L(SAB_LIST.map((s) => [`${s.icon} ${t(s.name)}`, t(s.text)]))] },
  { id: 'bowlers', name: N_('Bowlers'), body: () => [...P(t('Power raises the top speed, control slows the meters and spin bends the ball.')),
    ...CAST_LIST.map((c) => h('div', { class: 'help-row' }, h('img', { src: portrait(c.id), alt: '', loading: 'lazy' }), h('div', {}, H(c.name), h('p', {}, h('b', {}, t(c.title)), '. ', t(c.bio)), statRow(c))))] },
  { id: 'points', name: N_('Points'), body: () => [
    ...P(t('Every finished game gives points for the top list. They grow with the score, the length of the game and the difficulty, with something extra for beating computer players.'),
      t('Solo levels give one to three stars. One star opens the next level, and the top list counts your best result on every level.'),
      t('Points are also experience: start as a Gutter Gosling and work your way up to Kingpin.'))] },
  { id: 'keys', name: N_('Controls'), body: () => [
    h('table', { class: 'keys-table' }, h('tbody', {}, ACTIONS.map((a) => h('tr', {}, h('td', {}, t(a.label)), h('td', {}, get().keys[a.id].map((k) => h('kbd', {}, keyName(k)))))))),
    ...P(t('Change the keys in the settings.')),
    H(t('Gamepad')),
    L([[t('Stick or d-pad'), t('step sideways, move in menus')], ['A', t('aim, power, spin, confirm')], ['B / Start', t('pause menu, back')], ['X', t('start the throw over')], ['Y', t('show the oil on the lane')], ['LB', t('switch between 3D and 2D')], ['RB', t('fast forward')]])] },
];
export function statRow(c) { return h('div', { class: 'stats' }, [t('Power'), t('Control'), t('Spin')].map((n, i) => h('span', {}, n, stars(c.stats[i])))); }
