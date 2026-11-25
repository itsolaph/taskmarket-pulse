#!/usr/bin/env node
/* Minimal static server for dist/ (no dependencies).
   node scripts/serve.mjs [--port 8080] [--rebuild-hourly]
   --rebuild-hourly runs the build at start and then at minute 7 of every hour,
   for self-hosting without GitHub Actions (this is what the Dockerfile runs). */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 8080;
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };

const build = () => new Promise((res) => {
  const p = spawn(process.execPath, [join(ROOT, 'scripts/build.mjs')], { stdio: 'inherit' });
  p.on('exit', res);
});
if (args.includes('--rebuild-hourly')) {
  await build();
  const next = () => { const d = new Date(); d.setUTCMinutes(7, 0, 0); if (d <= new Date()) d.setUTCHours(d.getUTCHours() + 1); return d - new Date(); };
  const loop = () => setTimeout(async () => { await build(); loop(); }, next());
  loop();
}

createServer(async (req, res) => {
  try {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let f = join(DIST, p);
    if (!f.startsWith(DIST)) throw new Error('outside');
    if ((await stat(f).catch(() => null))?.isDirectory()) f = join(f, 'index.html');
    const body = await readFile(f);
    const ext = extname(f);
    res.writeHead(200, {
      'content-type': TYPES[ext] || 'application/octet-stream',
      // HTML and data refresh hourly; let caches hold them a minute, fonts and images a day
      'cache-control': ext === '.html' || ext === '.json' ? 'public, max-age=60' : 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
}).listen(port, () => console.log(`serving dist/ on http://localhost:${port}`));
