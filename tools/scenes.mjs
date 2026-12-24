// Pictures of the alleys (web/img/alley-*.webp) from the stage viewer.
//   node tools/scenes.mjs [alleys...]
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { ALLEY_LIST } from '../web/js/core/data.js';
const { chromium } = createRequire('/usr/lib/node_modules/')('playwright');
const root = new URL('..', import.meta.url).pathname, types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const srv = createServer(async (q, s) => { try { const p = new URL(q.url, 'http://x').pathname; if (p.includes('..')) throw 0; s.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream'); s.end(await readFile(root + p)); } catch { s.statusCode = 404; s.end(); } }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ALLEY_LIST.map((a) => a.id)) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => { console.error(id, e.message); process.exitCode = 1; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/stage.html?v=${id}&mode=film&p=0,1.75,3.6,0,0.75,-12,56`); await p.waitForFunction('window.done', null, { timeout: 60000 });
  const png = (await p.screenshot()).toString('base64');
  const url = await p.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = 640; c.height = 360; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.8); }, png);
  await writeFile(`${root}web/img/alley-${id}.webp`, Buffer.from(url.split(',')[1], 'base64')); await p.close();
}
await b.close(); srv.close();
