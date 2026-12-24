// Looks at baked characters: tools/view.html?c=moose,duck&clip=idle&t=1&yaw=20&dist=3&y=1&shells=16
import * as T from '../web/vendor/three.js';
import { Character } from '../web/js/gfx/character.js';
import { Animator } from '../web/js/gfx/anim.js';
import { studio } from '../web/js/gfx/lights.js';
const q = new URLSearchParams(location.search), num = (k, d) => Number(q.get(k) ?? d);
await document.fonts.load('20px "Lilita One"');
const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(innerWidth, innerHeight); r.setPixelRatio(num('dpr', 1)); r.toneMapping = T.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
document.body.append(r.domElement);
const scene = new T.Scene(); studio(scene, r, { floor: true });
const cam = new T.PerspectiveCamera(num('fov', 28), innerWidth / innerHeight, 0.05, 50);
const names = q.get('pins') ? [] : (q.get('c') || 'moose').split(','), clips = (q.get('clip') || 'idle').split(',');
const list = await Promise.all(names.map((n) => Character.create(n, { shells: num('shells', 16) })));
list.forEach((c, i) => { c.position.x = (i - (list.length - 1) / 2) * num('gap', 1.1); c.rotation.y = num('yaw', 20) * Math.PI / 180; scene.add(c);
  if (c.meta.animal) return; const a = new Animator(c, i); a.play(clips[i % clips.length], { fade: 0, at: num('t', 1) + (clips.length === 1 && q.get('spread') ? i * Number(q.get('spread')) : 0) }); a.update(0.0001); });
if (q.get('pins')) { // pins=classic,ship&type=tenpin&mood=calm,smug&pose=rest,hips&special=gold
  const { PinSet } = await import('../web/js/gfx/pins.js');
  const skins = q.get('pins').split(','), moods = (q.get('mood') || 'calm').split(','), poses = (q.get('pose') || 'rest').split(',');
  skins.forEach((sk, i) => { const s = new PinSet(scene); s.build(q.get('type') || 'tenpin', sk, [{ special: q.get('special') }]); const p = s.list[0]; p.g.position.x = (i - (skins.length - 1) / 2) * num('gap', 0.2); p.g.rotation.y = num('yaw', 0) * Math.PI / 180; p.act(moods[i % moods.length], poses[i % poses.length]); p.t = i; p.blink = 9; for (let n = 0; n < 60; n++) s.update(0.016, cam.position); });
}
const y = num('y', 0.85), d = num('dist', 4);
cam.position.set(num('cx', 0), y + d * 0.08, d); cam.lookAt(num('cx', 0), y, 0);
r.render(scene, cam); r.render(scene, cam);
window.done = true;
