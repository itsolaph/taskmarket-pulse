#!/usr/bin/env node
/* Renders static/og.png (1200x630 share card) from the last build's heat map.
   Optional dev tool, not part of the hourly build: the card carries no figures,
   so it never goes stale. Needs playwright-core and a Chromium:
     npm i --no-save playwright-core && CHROME_PATH=/path/to/chrome node scripts/make-og.mjs */
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(process.cwd(), 'package.json'));
const { chromium } = require('playwright-core');
const data = JSON.parse(await readFile(join(ROOT, 'dist/data/page.json'), 'utf8'));
const { g, max } = data.heat['30d'];
let peak = [0, 0, -1];
g.forEach((r, d) => r.forEach((c, h) => { if (c > peak[2]) peak = [d, h, c]; }));
const tiles = g.map((r, d) => r.map((c, h) => {
  const t = max ? Math.sqrt(c / max) : 0;
  const pk = d === peak[0] && h === peak[1];
  return `<i style="${pk ? 'background:#FFF6E8;box-shadow:0 0 0 2px #12100E,0 0 4px 3px #FFF6E8,0 0 24px rgba(255,246,232,.8)' : c ? `background:rgba(255,246,232,${(0.08 + 0.92 * t).toFixed(3)})` : 'outline:1px solid #453E37'}"></i>`;
}).join('')).join('');
const f = (n) => pathToFileURL(join(ROOT, 'static', n)).href;
const html = `<!doctype html><html><head><style>
@font-face{font-family:IS;src:url(${f('fonts/InstrumentSerif-Regular.woff2')})}
@font-face{font-family:ISI;src:url(${f('fonts/InstrumentSerif-Italic.woff2')})}
@font-face{font-family:IT;src:url(${f('fonts/InterTight.woff2')})}
@font-face{font-family:DM;src:url(${f('fonts/DepartureMono.woff2')})}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{background:#12100E radial-gradient(900px 520px at 100% 0%,#3A1420 0%,rgba(58,20,32,.5) 40%,rgba(18,16,14,0) 75%);color:#EFE9E2;font-family:IT;position:relative}
.lock{position:absolute;left:64px;top:52px;height:68px}
h1{position:absolute;left:64px;top:190px;margin:0;font:400 104px/.92 IS;letter-spacing:-1px}
h1 em{font:400 104px/.92 ISI;color:#E74079}
p{position:absolute;left:64px;bottom:58px;margin:0;font:500 24px/1.35 IT;color:#B0A79D;max-width:440px}
.grid{position:absolute;right:64px;top:212px;display:grid;grid-template-columns:repeat(24,18px);gap:4px}
.grid i{display:block;width:18px;height:18px;border-radius:5px}
.cap{position:absolute;right:64px;top:394px;font:16px DM;color:#B0A79D}
.url{position:absolute;right:64px;top:72px;font:26px DM;color:#EFE9E2}
.name{position:absolute;right:64px;bottom:58px;font:600 22px IT;color:#B0A79D}
</style></head><body>
<img class="lock" src="${f('img/lockup.png')}">
<h1>The market,<br>hour by <em>hour.</em></h1>
<div class="grid">${tiles}</div>
<div class="cap">Activity by hour of week, UTC</div>
<p>Live Tempo and Base figures from the public API, rebuilt every hour.</p>
<div class="url">taskmarket.dev</div>
<div class="name">Taskmarket Pulse</div>
</body></html>`;
const tmp = join(ROOT, 'dist', '_og.html');
await writeFile(tmp, html);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(tmp).href);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: join(ROOT, 'static', 'og.png') });
await browser.close();
console.log('wrote static/og.png');
