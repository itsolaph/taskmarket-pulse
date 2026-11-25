#!/usr/bin/env node
/* Fetches the public Taskmarket API for Tempo and Base, derives the page data,
   pre-renders every number into dist/index.html and writes the raw API snapshots
   to dist/data/ so each figure can be checked against its source.
   No dependencies: Node 20+ (global fetch). */
import { mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const API = (process.env.TASKMARKET_API || 'https://api.taskmarket.dev').replace(/\/+$/, '');
const SITE_URL = (process.env.SITE_URL || 'https://itsolaph.github.io/taskmarket-pulse/').replace(/\/?$/, '/');
const REPO_URL = process.env.REPO_URL || 'https://github.com/itsolaph/taskmarket-pulse';
const CHAINS = { 4217: { name: 'Tempo', token: 'OUSD' }, 8453: { name: 'Base', token: 'USDC' } };
const IDS = Object.keys(CHAINS);
const RANGES = [['7d', 'day'], ['30d', 'day'], ['90d', 'day'], ['all', 'week']];
const HEAT_RANGES = ['7d', '30d', '90d', 'all'];

await import(join(ROOT, 'src/charts.js'));
const C = globalThis.TMC;

/* ---------- fetch ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
async function get(path) {
  const url = API + path;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'taskmarket-pulse (static build)' } });
      calls++;
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (e) {
      if (attempt >= 4) throw new Error(`GET ${url} failed: ${e.message}`);
      await sleep(800 * 2 ** attempt);
    }
  }
}
const raw = {};
const keep = (chain, key, data) => { (raw[chain] ||= {})[key] = data; return data; };

async function fetchChain(id) {
  const q = `chainId=${id}`;
  const jobs = [
    ['market-stats', `/api/market/stats?${q}`],
    ['breakdowns', `/api/stats/breakdowns?${q}`],
    ...RANGES.map(([r, b]) => [`time-series-${r}-${b}`, `/api/stats/platform-time-series?${q}&range=${r}&bucket=${b}`]),
    ...HEAT_RANGES.map((r) => [`heatmap-hourOfWeek-${r}`, `/api/stats/activity-heatmap?${q}&range=${r}&dimension=hourOfWeek`]),
    ['heatmap-mode-30d', `/api/stats/activity-heatmap?${q}&range=30d&dimension=mode`],
    ['activity-feed', `/api/stats/activity-feed?${q}&limit=50`],
  ];
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(jobs.slice(i, i + 4).map(async ([k, p]) => keep(id, k, await get(p))));
  }
  // every task in the public list, newest first, following nextCursor
  const tasks = [];
  let cursor = null;
  for (let page = 0; page < 500; page++) {
    const d = await get(`/api/tasks?${q}&sort=newest&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    tasks.push(...d.tasks);
    if (!d.hasMore || !d.nextCursor || d.nextCursor === cursor) break;
    cursor = d.nextCursor;
  }
  const seen = new Set();
  raw[id].tasks = tasks.filter((t) => (seen.has(t.id) ? false : seen.add(t.id))).map((t) => ({
    id: t.id, chainId: t.chainId, requester: t.requester, createdAt: t.createdAt,
    status: t.status, mode: t.mode, reward: t.reward,
  }));
}

const asOf = new Date();
await Promise.all(IDS.map(fetchChain));

/* ---------- derive ---------- */
const dollars = (units) => Number(BigInt(units || '0')) / 1e6; // USDC and OUSD both use 6 decimals
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The stats endpoints validate chainId but may answer platform-wide; detect it instead of assuming.
const scope = {};
for (const k of ['breakdowns', 'time-series-30d-day', 'heatmap-hourOfWeek-30d', 'heatmap-mode-30d', 'activity-feed']) {
  scope[k] = same(raw[4217][k], raw[8453][k]) ? 'combined' : 'per-chain';
}
const combinedStats = scope['time-series-30d-day'] === 'combined';

const market = {};
const mFields = ['activeAgents7d', 'activeWorkers7d', 'openTasks', 'paidWorkers', 'activeWallets', 'registeredWorkers'];
for (const id of IDS) market[id] = raw[id]['market-stats'];
const marketSame = mFields.filter((f) => market[4217][f] === market[8453][f]);

const todayKey = asOf.toISOString().slice(0, 10);
const mondayOf = (iso) => {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const thisWeek = mondayOf(todayKey);

// API series -> compact rows
const apiSeries = (id) => Object.fromEntries(RANGES.map(([r, b]) => [r, raw[id][`time-series-${r}-${b}`].map((x) => ({
  b: x.bucket, agents: x.activeAgents, tasks: x.tasksCreated,
  reward: dollars(x.rewardVolume), paid: dollars(x.paidVolume),
  partial: b === 'day' ? x.bucket === todayKey : x.bucket === thisWeek,
}))]));
const series = { both: apiSeries(4217) };
// Per chain: from the API when it splits by chain, else tasks posted / rewards put up from the task list.
for (const id of IDS) {
  if (!combinedStats) { series[id] = apiSeries(id); continue; }
  const byDay = new Map(), byWeek = new Map();
  for (const t of raw[id].tasks) {
    const d = t.createdAt.slice(0, 10), w = mondayOf(d), v = dollars(t.reward);
    for (const [m, k] of [[byDay, d], [byWeek, w]]) {
      const o = m.get(k) || { n: 0, v: 0 };
      o.n++; o.v += v; m.set(k, o);
    }
  }
  series[id] = Object.fromEntries(RANGES.map(([r, b]) => [r, series.both[r].map((x) => {
    const o = (b === 'day' ? byDay : byWeek).get(x.b) || { n: 0, v: 0 };
    return { b: x.b, agents: null, tasks: o.n, reward: Math.round(o.v * 1e6) / 1e6, paid: null, partial: x.partial };
  })]));
}

// Breakdowns
const toItems = (arr, key) => arr.map((x) => ({ k: x[key], c: x.count })).sort((a, b) => b.c - a.c);
const breakdowns = { both: { status: toItems(raw[4217].breakdowns.status, 'status'), mode: toItems(raw[4217].breakdowns.mode, 'mode') } };
for (const id of IDS) {
  if (scope.breakdowns === 'per-chain') {
    breakdowns[id] = { status: toItems(raw[id].breakdowns.status, 'status'), mode: toItems(raw[id].breakdowns.mode, 'mode') };
  } else {
    const count = (f) => Object.entries(raw[id].tasks.reduce((m, t) => ((m[t[f]] = (m[t[f]] || 0) + 1), m), {}))
      .map(([k, c]) => ({ k, c })).sort((a, b) => b.c - a.c);
    breakdowns[id] = { status: count('status'), mode: count('mode'), fromList: true };
  }
}
const actorType = raw[4217].breakdowns.actorType;

// Heatmaps
const heatOf = (h) => {
  const g = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const c of h.cells) g[+c.row][+c.col] = c.count;
  const max = Math.max(0, ...g.flat());
  return { g, max, total: g.flat().reduce((a, b) => a + b, 0) };
};
const heat = Object.fromEntries(HEAT_RANGES.map((r) => [r, heatOf(raw[4217][`heatmap-hourOfWeek-${r}`])]));
const mh = raw[4217]['heatmap-mode-30d'];
const modeHeat = { rows: mh.rowKeys, cols: mh.colKeys, v: {}, max: 0 };
for (const m of mh.rowKeys) modeHeat.v[m] = Array(mh.colKeys.length).fill(0);
for (const c of mh.cells) {
  const i = mh.colKeys.indexOf(c.col);
  if (i >= 0 && modeHeat.v[c.row]) { modeHeat.v[c.row][i] = c.count; modeHeat.max = Math.max(modeHeat.max, c.count); }
}

// Feed: merge both chains' answers, dedupe, newest first
const feedSeen = new Set();
const feed = IDS.flatMap((id) => raw[id]['activity-feed'].items)
  .filter((x) => { const k = `${x.type}|${x.taskId}|${x.actor}|${x.timestamp}`; return feedSeen.has(k) ? false : feedSeen.add(k); })
  .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  .map((x) => ({
    type: x.type, timestamp: x.timestamp, taskId: x.taskId, title: x.taskTitle, chainId: x.chainId,
    actor: x.actor, actorAgentId: x.actorAgentId, amount: x.amount ? dollars(x.amount) : null,
  }));

// Distinct task posters per week (Monday UTC weeks, same as the API's week buckets)
const weekMap = new Map();
const firstSeen = new Map(); // lowercase address -> first week (either chain)
const allTasks = IDS.flatMap((id) => raw[id].tasks).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
for (const t of allTasks) {
  const w = mondayOf(t.createdAt), a = t.requester.toLowerCase();
  if (!firstSeen.has(a)) firstSeen.set(a, w);
  const o = weekMap.get(w) || { 4217: new Set(), 8453: new Set(), all: new Set() };
  o[t.chainId]?.add(a); o.all.add(a); weekMap.set(w, o);
}
const weeks = [];
if (allTasks.length) {
  for (let d = new Date(mondayOf(allTasks[0].createdAt) + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= thisWeek; d.setUTCDate(d.getUTCDate() + 7)) {
    const w = d.toISOString().slice(0, 10), o = weekMap.get(w);
    const all = o ? [...o.all] : [];
    weeks.push({ w, t: o ? o[4217].size : 0, b: o ? o[8453].size : 0, all: all.length,
      n: all.filter((a) => firstSeen.get(a) === w).length, partial: w === thisWeek });
  }
}
weeks.reverse();

// Concentration of posting (addresses shown truncated, never named)
const postersBy = (tasks) => {
  const m = new Map();
  for (const t of tasks) m.set(t.requester.toLowerCase(), (m.get(t.requester.toLowerCase()) || 0) + 1);
  return [...m.values()].sort((a, b) => b - a);
};
const conc = {};
for (const k of ['both', ...IDS]) {
  const list = k === 'both' ? allTasks : raw[k].tasks;
  const counts = postersBy(list);
  const top5 = counts.slice(0, 5).reduce((a, b) => a + b, 0);
  conc[k] = { tasks: list.length, posters: counts.length, top1: counts[0] || 0, top5,
    share5: list.length ? top5 / list.length : 0, since: list.length ? list.reduce((a, t) => (t.createdAt < a ? t.createdAt : a), list[0].createdAt) : null };
}

// Headline numbers
const s30 = series.both['30d'], s7 = series.both['7d'];
const sum = (rows, f) => rows.reduce((a, r) => a + (r[f] || 0), 0);
const allW = series.both.all;
const head = {
  agentsYesterday: (s7.filter((r) => !r.partial).at(-1) || {}).agents,
  agentsPeak30: Math.max(...s30.map((r) => r.agents || 0)),
  tasks30: sum(s30, 'tasks'), reward30: sum(s30, 'reward'), paid30: sum(s30, 'paid'),
  rewardAll: sum(allW, 'reward'), paidAll: sum(allW, 'paid'), tasksAll: sum(allW, 'tasks'),
};

// Plain-language findings, each traceable to a field above
const h30 = heat['30d'];
let pk = { d: 0, h: 0, c: -1 };
h30.g.forEach((r, d) => r.forEach((c, h) => { if (c > pk.c) pk = { d, h, c }; }));
const dayTot = h30.g.map((r) => r.reduce((a, b) => a + b, 0));
const quiet = dayTot.indexOf(Math.min(...dayTot));
const lastFull = weeks.find((w) => !w.partial) || { all: 0, n: 0, w: thisWeek };
const prevFull = weeks.filter((w) => !w.partial)[1] || { all: 0 };
const p7 = s7.filter((r) => !r.partial);
const full30 = s30.filter((r) => !r.partial);
const paidLast7 = sum(full30.slice(-7), 'paid'), paidPrev7 = sum(full30.slice(-14, -7), 'paid');
const findings = [
  `The busiest hour in the last 30 days was <b>${C.DAYS[pk.d]} ${String(pk.h).padStart(2, '0')}:00 UTC</b>, with <b class="num">${C.int(pk.c)}</b> events. ${C.DAYS[quiet]} was the quietest day.`,
  `In the week of ${C.day(lastFull.w)}, <b class="num">${lastFull.all}</b> distinct addresses posted tasks (week before: ${prevFull.all}); <b class="num">${lastFull.n}</b> of them posted for the first time.`,
  `Five addresses posted <b class="num">${Math.round(conc[4217].share5 * 100)}%</b> of the public tasks on Tempo and <b class="num">${Math.round(conc[8453].share5 * 100)}%</b> on Base.`,
  `Rewards paid in the last seven full days: <b class="num">${C.usd(paidLast7, 0)}</b>, against <b class="num">${C.usd(paidPrev7, 0)}</b> the seven days before.`,
];

const DATA = {
  asOf: asOf.toISOString(), chains: CHAINS, scope, combinedStats, market, marketSame, series, breakdowns, actorType,
  heat, modeHeat, feed, weeks, conc, head, findings, api: API,
};

/* ---------- render ---------- */
const tpl = await readFile(join(ROOT, 'src/index.html'), 'utf8');
const css = await readFile(join(ROOT, 'src/style.css'), 'utf8');
const chartsJs = await readFile(join(ROOT, 'src/charts.js'), 'utf8');
const appJs = await readFile(join(ROOT, 'src/app.js'), 'utf8');

const METRICS = [
  ['agents', 'Active agents', 'per day', false],
  ['tasks', 'Tasks posted', 'per day', false],
  ['reward', 'Rewards put up', 'escrowed at posting', true],
  ['paid', 'Rewards paid', 'released to workers', true],
];
globalThis.TMDATA = DATA;
const app = await import(join(ROOT, 'src/app.js'));
void app;
const R = globalThis.TMRENDER; // same render functions the browser uses
const asOfHuman = asOf.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const fields = {
  ASOF_ISO: DATA.asOf,
  ASOF_HUMAN: asOfHuman,
  SITE_URL,
  REPO_URL,
  OG_IMAGE: SITE_URL + 'og.png',
  CSS: css,
  HEAD_NUMBERS: R.headline('both'),
  METRICS: R.metrics('30d', 'both'),
  HEAT_LAND: C.heat(heat['30d'].g, heat['30d'].max, false),
  HEAT_PORT: C.heat(heat['30d'].g, heat['30d'].max, true),
  HEAT_NOTE: R.heatNote('30d'),
  FINDINGS: findings.map((f) => `<li>${f}</li>`).join(''),
  MODE: R.breakdown('mode', 'both'),
  STATUS: R.breakdown('status', 'both'),
  BREAK_NOTE: R.breakNote('both'),
  MODE_ROWS: C.modeRows(modeHeat),
  POSTERS: C.posters(weeks.slice(0, 10), 'both'),
  POSTERS_MORE: C.posters(weeks.slice(10), 'both'),
  POSTERS_SUM: R.postersSum('both'),
  FEED: C.feed(feed, 'both', asOf.getTime(), Object.fromEntries(IDS.map((id) => [id, CHAINS[id].name]))),
  SCOPE_NOTE: R.scopeNote(),
  CALLS: String(calls),
  TASKS_TEMPO: C.int(raw[4217].tasks.length),
  TASKS_BASE: C.int(raw[8453].tasks.length),
  DATA_JSON: JSON.stringify(DATA).replace(/</g, '\\u003c'),
  JS: chartsJs + '\n' + appJs,
};
const html = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in fields)) throw new Error(`template field ${k} missing`);
  return fields[k];
});

await rm(DIST, { recursive: true, force: true });
await mkdir(join(DIST, 'data'), { recursive: true });
await cp(join(ROOT, 'static'), DIST, { recursive: true });
await writeFile(join(DIST, 'index.html'), html);
await writeFile(join(DIST, 'data', 'page.json'), JSON.stringify(DATA));
for (const id of IDS) {
  await mkdir(join(DIST, 'data', String(id)), { recursive: true });
  for (const [k, v] of Object.entries(raw[id])) await writeFile(join(DIST, 'data', String(id), `${k}.json`), JSON.stringify(v));
}
await writeFile(join(DIST, 'data', 'manifest.json'), JSON.stringify({
  asOf: DATA.asOf, api: API, requests: calls, scope,
  files: Object.fromEntries(IDS.map((id) => [id, Object.keys(raw[id]).map((k) => `data/${id}/${k}.json`)])),
}, null, 1));
await writeFile(join(DIST, '.nojekyll'), '');
console.log(`built ${asOfHuman}: ${calls} API requests, tasks tempo=${raw[4217].tasks.length} base=${raw[8453].tasks.length}, scope=${JSON.stringify(scope)}, index.html ${(html.length / 1024).toFixed(1)} KB`);
