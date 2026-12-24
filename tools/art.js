// Page for tools/art.mjs: window.shoot(name, kind, w, h) returns a WebP data URL.
import * as T from '../web/vendor/three.js';
import { Character } from '../web/js/gfx/character.js';
import { Animator } from '../web/js/gfx/anim.js';
import { studio } from '../web/js/gfx/lights.js';
await document.fonts.load('20px "Lilita One"');
const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.toneMapping = T.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.setClearColor(0, 0);
const scene = new T.Scene(); studio(scene, r, { floor: false }); scene.background = null;
const SHOTS = { calm: ['idle', 1, 22, 'face'], happy: ['jump', 0.42, 14, 'face'], sad: ['slump', 0.55, 18, 'face'], full: ['idle', 1, 24, 'body'] };
const JOY = { lion: ['flex', 1], bear: ['flex', 1], hippo: ['sing', 1.2], penguin: ['bow', 0.1] };
window.shoot = async (name, kind, w, h) => {
  const c = await Character.create(name, { shells: 30 }); scene.add(c);
  let [clip, at, yaw, frame] = SHOTS[kind]; if (kind === 'happy' && JOY[name]) [clip, at] = JOY[name];
  c.rotation.y = (yaw * Math.PI) / 180;
  const a = new Animator(c, 1); a.play(clip, { fade: 0, at }); for (let i = 0; i < 12; i++) a.update(0.001);
  r.setPixelRatio(1); r.setSize(w * 2, h * 2);
  const cam = new T.PerspectiveCamera(20, w / h, 0.05, 50); c.updateMatrixWorld(true);
  const H = c.meta.height || 1.6, head = c.bone.head.getWorldPosition(new T.Vector3());
  if (frame === 'face') { const s = Math.max(0.5, H * 0.36); cam.position.set(0, head.y + 0.1, s / 2 / Math.tan((10 * Math.PI) / 180) + 0.35); cam.lookAt(head.x * 0.7, head.y + (kind === 'happy' ? 0.02 : 0.05), 0); } else { cam.position.set(0, H * 0.62, (H * 0.6) / Math.tan((10 * Math.PI) / 180)); cam.lookAt(0, H * 0.53, 0); }
  r.render(scene, cam); r.render(scene, cam);
  const q = document.createElement('canvas'); q.width = w; q.height = h; const g = q.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, w, h);
  c.removeFromParent(); c.dispose();
  return q.toDataURL('image/webp', 0.86);
};
window.ready = true;
