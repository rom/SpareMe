// Shows a venue: tools/stage.html?v=ship&mode=aim&q=high&cast=moose,duck&rules=tenpin&level=4&t=1
import R from '../web/vendor/rapier.js';
import { Stage } from '../web/js/gfx/stage.js';
import { makeLane } from '../web/js/core/lane.js';
import { RULES } from '../web/js/core/rules.js';
import { LEVELS } from '../web/js/core/levels.js';
import { CAST } from '../web/js/core/data.js';
const q = new URLSearchParams(location.search), num = (k, d) => Number(q.get(k) ?? d);
await R.init(); await document.fonts.load('20px "Lilita One"');
const st = new Stage(document.getElementById('c'), { quality: q.get('q') || 'medium' });
const level = q.get('level') ? LEVELS[num('level', 1) - 1] : null, v = q.get('v') || level?.alley || 'classic', rules = RULES[q.get('rules') || 'tenpin'];
st.load(v, { seed: 3 }); await st.crowdReady;
const l = makeLane(R, { alley: v, rules, level, seed: 5, sabotage: q.get('sab'), bumpers: !!q.get('bump') });
st.setLane(l, level?.pin || rules.pin, !!q.get('bump'));
const cast = (q.get('cast') || 'moose,raccoon').split(','); st.setBall(CAST[cast[0]].ball, level?.pin || rules.pin); await st.setCast(cast, cast[0]);
st.view(q.get('mode') || 'aim', { cut: true });
if (q.get('p')) { const p = q.get('p').split(',').map(Number); st.film = (t, a, b) => { a.set(p[0], p[1], p[2]); b.set(p[3], p[4], p[5]); return p[6] || 40; }; st.view('film', { cut: true }); }
if (q.get('shot')) { const [x, angle, power, spin, until] = q.get('shot').split(',').map(Number); st.phase = 'watch'; st.throwT = 3; st.inHand = false; l.sim.roll({ x, angle, power, spin }); let t = 0; while (t < until) { l.sim.step(1 / 60); t += 1 / 60; for (const e of l.sim.events.splice(0)) st.pinEvent(e); st.place(l.sim.snapshot()); st.update(1 / 60); } }
if (q.get('emote')) { st.throwT = 3; st.emote(q.get('emote')); st.crowd.mood('cheer'); if (q.get('conf')) st.confetti(); }
for (let i = 0; i < num('t', 1) * 30; i++) st.update(1 / 30);
st.cut = true; st.update(0.001); const t0 = performance.now(); st.render(); st.render();
window.info = JSON.stringify(st.r.info.render); console.warn('render', v, Math.round(performance.now() - t0), 'ms', window.info); window.done = true; window.st = st;
