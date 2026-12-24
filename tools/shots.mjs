// The pictures in docs/images and the arcade cover, from the running game.
//   ./bin/spareme -port 8300 -demo-seconds 0 &   node tools/shots.mjs [names...]
// The game runs without drawing until the moment is right, so this works on a
// computer without a graphics card too. SPAREME_URL overrides the address.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/usr/lib/node_modules/')('playwright');
const url = process.env.SPAREME_URL || 'http://127.0.0.1:8300/', out = new URL('../docs/images/', import.meta.url).pathname, cover = new URL('../deploy/arcade/spareme.jpg', import.meta.url).pathname;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open({ w = 1280, h = 720, dpr = 1.5, set = {}, touch = false } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: touch }), p = await c.newPage();
  p.on('pageerror', (e) => console.error('page error:', e.message));
  await p.addInitScript((s) => localStorage.setItem('spareme.settings.v1', s), JSON.stringify({ quality: 'high', name: 'Alva', lang: 'en', seen: { intro: 1 }, ...set }));
  await p.goto(url); await p.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60000 });
  await p.evaluate(() => { window.draw = (on) => { const s = spareme.stage; if (s) { if (on) delete s.render; else s.render = () => {}; } }; draw(false); });
  p.click$ = (re) => p.evaluate((r) => { const x = [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.closest('.closing') && new RegExp(r).test(e.textContent)).pop(); if (!x) throw Error('no button ' + r); x.click(); }, re);
  p.snap = async (path) => { await p.evaluate(async () => { const g = spareme.game; g.paused = true; draw(true); g.tick(0.016); draw(false); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }); await p.screenshot({ path, type: 'jpeg', quality: 86, animations: 'disabled', timeout: 90000 }); console.log(path.split('/').pop()); await c.close(); };
  return p;
}
/** Plays o by the script in the page; at() says when to stop. */
async function moment(p, o, shot, at, more = 0) {
  await p.evaluate(async ([o, shot, at, more]) => {
    const g = spareme.game, c = spareme.controls(), stop = new Function('g', 'return ' + at); const app = document.getElementById('app');
    app.replaceChildren(); document.documentElement.classList.remove('attract'); g.abort(); await new Promise((r) => setTimeout(r, 200)); app.replaceChildren(); document.documentElement.classList.remove('attract');
    if (o.level) o.level = (await import('/js/core/levels.js')).LEVELS[o.level - 1];
    g.play({ mode: 'quick', difficulty: 'normal', rules: 'tenpin', length: 10, crowd: ['frog', 'hippo', 'goat', 'duck', 'bear', 'walrus', 'redpanda'], seed: 11, ...o }).catch(() => {});
    for (let i = 0; i < 6000; i++) { g.tick(0.033); if (i % 3 === 0) await new Promise((r) => setTimeout(r)); if (c.phase === 'aim' && shot && c.t > 0.6) { c.x = shot.x; c.finish(shot); } if (stop(g)) break; if (i === 5999) throw Error('the moment never came: ' + at); }
    for (let i = 0; i < more; i++) g.tick(0.033);
  }, [o, shot, at, more]);
}
const two = (a = 'moose', z = 'raccoon') => [{ name: 'Alva', bowler: a }, { name: { raccoon: 'Rolle', lion: 'Leopold', bear: 'Björn', penguin: 'Pontus', duck: 'Dame Kvack', redpanda: 'Mochi', frog: 'Major Grodd', goat: 'Morgana' }[z], bowler: z, cpu: true, skill: 0.8 }];
const POCKET = { x: 0.09, angle: -0.003, power: 0.72, spin: 0 };
const SCENES = {
  title: async () => { const p = await open(); await p.waitForTimeout(500); await p.evaluate(async () => { for (let i = 0; i < 60; i++) spareme.game.tick(0.033); }); await p.snap(out + 'title.jpg'); },
  strike: async () => { const p = await open(); await moment(p, { alley: 'classic', players: two() }, POCKET, 'g.struck', 9); await p.snap(out + 'strike.jpg'); },
  impact: async () => { const p = await open(); await moment(p, { alley: 'palace', players: two('hippo', 'lion') }, POCKET, 'g.log?.some(e=>e.type==="impact")', 9); await p.snap(out + 'impact.jpg'); },
  aim: async () => { const p = await open(); await moment(p, { alley: 'viking', players: two('duck', 'bear') }, null, 'g.controls.phase==="aim"&&g.controls.t>1.2'); await p.snap(out + 'aim.jpg'); },
  smug: async () => { const p = await open(); await p.evaluate(() => { window.L = null; }); await moment(p, { alley: 'classic', players: two('frog', 'duck') }, POCKET, 'g.controls.phase==="aim"'); await p.evaluate(async () => { const g = spareme.game, P = g.l.sim.pins; g.controls.cancel(); g.abort(); g.l.sim.setRack([{ ...P[9].d, trait: null }]); g.view.setLane(g.l, 'tenpin', false, 'classic'); g.view.feel('after', { left: 1 }); g.view.inHand = false; g.l.sim.ball.setTranslation({ x: 0, y: -5, z: -21 }, true); g.view.view('last', { cut: true }); g.aborted = false; for (let i = 0; i < 40; i++) g.tick(0.033); const { t } = await import('/js/i18n.js'); g.hud.bubble(t('Last pin standing. Autographs later.'), () => g.view.pinSpot(0), 99999, 'pin'); g.tick(0.01); }); await p.snap(out + 'smug.jpg'); },
  flat: async () => { const p = await open({ set: { view: '2d' } }); await moment(p, { alley: 'sushi', players: two('redpanda', 'raccoon') }, POCKET, 'g.log?.some(e=>e.type==="impact")', 12); await p.snap(out + 'view-2d.jpg'); },
  moon: async () => { const p = await open(); await moment(p, { alley: 'moon', players: two('frog', 'penguin') }, POCKET, 'g.log?.some(e=>e.type==="impact")', 30); await p.snap(out + 'moon.jpg'); },
  trick: async () => { const p = await open(); await moment(p, { mode: 'solo', level: 22, alley: 'viking', players: two('bear').slice(0, 1) }, null, 'g.controls.phase==="aim"&&g.controls.t>0.8'); await p.snap(out + 'trick.jpg'); },
  solo: async () => { const p = await open(); await p.click$('^Solo'); await p.waitForTimeout(900); await p.snap(out + 'solo.jpg'); },
  quick: async () => { const p = await open({ h: 1000 }); await p.click$('^Quick'); await p.waitForTimeout(900); await p.snap(out + 'quick-game.jpg'); },
  settings: async () => { const p = await open({ h: 860, set: { theme: 'neon' } }); await p.click$('^Settings'); await p.click$('^Looks'); await p.waitForTimeout(900); await p.snap(out + 'settings.jpg'); },
  help: async () => { const p = await open({ set: { theme: 'ice' } }); await p.click$('^How to play'); await p.click$('^Alleys'); await p.waitForTimeout(900); await p.snap(out + 'help.jpg'); },
  film: async () => { const p = await open(); await p.click$('^Films'); await p.click$('^The league'); await p.evaluate(async () => { const f = spareme.films(), g = spareme.game; for (let i = 0; i < 400 && !f.on; i++) await new Promise((r) => setTimeout(r, 50)); let n = 0; for (let i = 0; i < 900; i++) { g.tick(0.033); if (i % 3 === 0) await new Promise((r) => setTimeout(r)); const s = document.querySelector('.subtitle')?.textContent || ''; if (/excellent hair/.test(s) && ++n > 60) break; } }); await p.snap(out + 'film.jpg'); },
  phone: async () => { const p = await open({ w: 390, h: 844, dpr: 2, touch: true }); await moment(p, { alley: 'ship', players: two('moose', 'duck') }, null, 'g.controls.phase==="aim"&&g.controls.t>1'); await p.snap(out + 'phone-game.jpg'); },
  phonetitle: async () => { const p = await open({ w: 390, h: 844, dpr: 2, touch: true, set: { lang: 'sv', theme: 'candy' } }); await p.waitForTimeout(700); await p.snap(out + 'phone-title.jpg'); },
  tablet: async () => { const p = await open({ w: 1024, h: 768, touch: true, set: { theme: 'forest' } }); await moment(p, { alley: 'haunted', rules: 'candlepin', players: two('goat', 'raccoon') }, POCKET, 'g.log?.some(e=>e.type==="impact")', 10); await p.snap(out + 'tablet.jpg'); },
  tv: async () => { const p = await open({ w: 3840, h: 2160, dpr: 1 }); await moment(p, { alley: 'ice', players: two('penguin', 'duck') }, null, 'g.controls.phase==="aim"&&g.controls.t>1'); await p.snap(out + 'tv-4k.jpg'); },
  boards: async () => { for (const [name, w, h, html] of [['alleys', 1280, 360, [['classic', 'ship', 'ice', 'moon', 'viking', 'sushi', 'haunted', 'palace'].map((a) => `img/alley-${a}.webp`), 25]], ['bowlers', 1280, 570, [['moose', 'raccoon', 'duck', 'hippo', 'flamingo', 'walrus', 'penguin', 'frog', 'bear', 'redpanda', 'goat', 'lion'].map((a) => `img/${a}-full.webp`), 16.6]]]) { const p = await open({ w, h, set: { view: '2d' } }); await p.evaluate(([list, w]) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;flex-wrap:wrap;align-content:center;background:radial-gradient(circle at 50% 40%,#5b2c6e,#2a1038)'; for (const src of list) { const i = new Image(); i.src = src; i.style.cssText = `width:${w}%;display:block`; d.append(i); } document.body.append(d); document.getElementById('lang-flags').hidden = true; }, html); await p.waitForTimeout(800); await p.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 86 }); console.log(name + '.jpg'); await p.context().close(); } },
  cover: async () => { const p = await open({ w: 960, h: 600, dpr: 1 }); await moment(p, { alley: 'classic', players: two() }, POCKET, 'g.log?.some(e=>e.type==="impact")', 11); await p.evaluate(() => { document.getElementById('hud-root').style.display = document.getElementById('lang-flags').style.display = 'none'; const s = document.createElement('div'); s.className = 'logo'; s.style.cssText = 'position:fixed;left:40px;top:120px;font-size:120px;z-index:9;animation:none'; s.innerHTML = '<span>Spare</span><span class="logo-bot">Me<i class="logo-pin" style="animation:none"></i></span>'; document.body.append(s); }); await p.snap(cover); },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES);
for (const n of names) try { await SCENES[n](); } catch (e) { console.error(n, e.message.slice(0, 300)); process.exitCode = 1; }
await b.close();
