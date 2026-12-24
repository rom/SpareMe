// Renders the portraits and posters in web/img from the game's own models.
//   node tools/art.mjs [names...]    needs Playwright with Chromium
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { CAST_LIST } from '../web/js/core/data.js';
const { chromium } = createRequire('/usr/lib/node_modules/')('playwright');
const root = new URL('..', import.meta.url).pathname, types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const srv = createServer(async (q, s) => { try { const p = new URL(q.url, 'http://x').pathname; if (p.includes('..')) throw 0; s.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream'); s.end(await readFile(root + p)); } catch { s.statusCode = 404; s.end(); } }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const names = process.argv.slice(2).length ? process.argv.slice(2) : CAST_LIST.map((c) => c.id);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); p.on('pageerror', (e) => { console.error(e.message); process.exit(1); });
await p.goto(`http://127.0.0.1:${srv.address().port}/tools/art.html`); await p.waitForFunction('window.ready');
for (const n of names) for (const [k, w, h] of [['calm', 256, 256], ['happy', 256, 256], ['sad', 256, 256], ['full', 480, 640]]) {
  const url = await p.evaluate(([a, c, d, e]) => window.shoot(a, c, d, e), [n, k, w, h]);
  await writeFile(`${root}web/img/${n}-${k}.webp`, Buffer.from(url.split(',')[1], 'base64'));
}
await b.close(); srv.close();
