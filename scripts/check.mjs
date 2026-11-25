#!/usr/bin/env node
/* Recomputes the headline figures straight from the raw API answers saved in
   dist/data/ and compares them with what the build wrote into the page.
   Exits non-zero on any mismatch, so a bad build is never deployed. */
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const j = async (p) => JSON.parse(await readFile(join(DIST, 'data', p), 'utf8'));
const page = await j('page.json');
const html = await readFile(join(DIST, 'index.html'), 'utf8');
let bad = 0;
const eq = (name, got, want) => {
  const ok = typeof want === 'number' ? Math.abs(got - want) < 1e-6 : got === want;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: page=${got} api=${want}`);
  if (!ok) bad++;
};
const units = (s) => Number(BigInt(s || '0')) / 1e6;

for (const id of ['4217', '8453']) {
  const m = await j(`${id}/market-stats.json`);
  for (const f of ['activeAgents7d', 'openTasks', 'paidWorkers']) eq(`${id} ${f}`, page.market[id][f], m[f]);
  const tasks = await j(`${id}/tasks.json`);
  eq(`${id} task count`, page.conc[id].tasks, tasks.length);
}
const ts = await j('4217/time-series-30d-day.json');
eq('tasks posted 30d', page.head.tasks30, ts.reduce((a, r) => a + r.tasksCreated, 0));
eq('rewards put up 30d', page.head.reward30, ts.reduce((a, r) => a + units(r.rewardVolume), 0));
eq('rewards paid 30d', page.head.paid30, ts.reduce((a, r) => a + units(r.paidVolume), 0));
eq('peak active agents 30d', page.head.agentsPeak30, Math.max(...ts.map((r) => r.activeAgents)));
const hm = await j('4217/heatmap-hourOfWeek-30d.json');
eq('heat map events 30d', page.heat['30d'].total, hm.cells.reduce((a, c) => a + c.count, 0));
const br = await j('4217/breakdowns.json');
eq('completed tasks', page.breakdowns.both.status.find((x) => x.k === 'completed').c, br.status.find((x) => x.status === 'completed').count);

// distinct posters in the newest full week, recomputed independently
const all = [...(await j('4217/tasks.json')), ...(await j('8453/tasks.json'))];
const full = page.weeks.find((w) => !w.partial);
const start = Date.parse(full.w + 'T00:00:00Z'), end = start + 7 * 864e5;
const set = new Set(all.filter((t) => { const c = Date.parse(t.createdAt); return c >= start && c < end; }).map((t) => t.requester.toLowerCase()));
eq(`distinct posters week of ${full.w}`, full.all, set.size);

// the page must carry the required labels
for (const s of ['Data as of', 'Methods', 'not an official Taskmarket product', '/api/market/stats', '/api/stats/breakdowns',
  '/api/stats/platform-time-series', '/api/stats/activity-heatmap', '/api/stats/activity-feed', '/api/tasks']) {
  const ok = html.includes(s);
  console.log(`${ok ? 'ok  ' : 'FAIL'} page mentions "${s}"`);
  if (!ok) bad++;
}
for (const s of ['google-analytics', 'gtag(', 'plausible', 'ethereum.request', 'walletconnect']) {
  if (html.toLowerCase().includes(s)) { console.log(`FAIL page contains "${s}"`); bad++; }
}
console.log(bad ? `${bad} check(s) failed` : 'all checks passed');
process.exit(bad ? 1 : 0);
