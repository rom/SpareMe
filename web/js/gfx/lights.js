// Environment maps and the portrait studio.
import * as T from '../../vendor/three.js';

/** A small room of coloured panels, turned into an environment map. */
export function envMap(renderer, { sky = 0x8899bb, ground = 0x443322, panels = [] } = {}) {
  const s = new T.Scene();
  const g = new T.SphereGeometry(10, 24, 16);
  const a = new T.Color(sky), b = new T.Color(ground), c = new T.Color();
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length / 3; i++) { const t = T.MathUtils.smoothstep(g.attributes.position.getY(i) / 10, -0.35, 0.5); c.lerpColors(b, a, t).toArray(col, i * 3); }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  for (const [x, y, z, w, h, color, k = 4] of panels) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  }
  const p = new T.PMREMGenerator(renderer);
  const rt = p.fromScene(s, 0.02);
  p.dispose();
  s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return rt.texture;
}

/** Three-point light for portraits, menus and the viewer. */
export function studio(scene, renderer, { floor = false, bg = 0x39415c, key = 0xfff0dc, fill = 0x7fa0ff, rimc = 0xff7fb0 } = {}) {
  scene.environment = envMap(renderer, { sky: 0x6f7c9c, ground: 0x5a4a44, panels: [[5, 6, 5, 5, 4, 0xffffff, 6], [-7, 3, 3, 3, 6, 0x9fb8ff, 2.5], [0, 7, -6, 8, 2, 0xffc0d8, 4]] });
  scene.environmentIntensity = 0.55;
  if (bg !== null) scene.background = new T.Color(bg);
  const k = new T.DirectionalLight(key, 2.6);
  k.position.set(2.5, 4, 4);
  k.castShadow = true;
  k.shadow.mapSize.set(2048, 2048);
  Object.assign(k.shadow.camera, { left: -4, right: 4, top: 4, bottom: -2, near: 0.5, far: 14 });
  k.shadow.bias = -0.0006; k.shadow.normalBias = 0.012; k.shadow.radius = 4;
  const f = new T.DirectionalLight(fill, 0.7); f.position.set(-4, 2, 3);
  const r = new T.DirectionalLight(rimc, 2.2); r.position.set(-2, 3.5, -4);
  scene.add(k, f, r);
  if (floor) { const m = new T.Mesh(new T.CircleGeometry(30, 48), new T.MeshStandardMaterial({ color: bg ?? 0x39415c, roughness: 0.8 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m); }
  return { key: k, fill: f, rim: r };
}
