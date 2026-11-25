/* Page logic. In Node (build) it only defines the render functions used for the
   pre-rendered HTML; in the browser it also wires the range and chain switches.
   It never calls the Taskmarket API: all data is embedded at build time. */
(function (root) {
  const C = root.TMC;
  const D = root.TMDATA || JSON.parse(document.getElementById('tm-data').textContent);
  const NAMES = { both: 'Both chains', 4217: 'Tempo', 8453: 'Base' };
  const RANGE_LABEL = { '7d': 'last 7 days', '30d': 'last 30 days', '90d': 'last 90 days', all: 'all time, by week' };
  const sum = (rows, f) => rows.reduce((a, r) => a + (r[f] || 0), 0);

  function cell(label, value, note, src) {
    return `<div class="hn" title="${C.esc(src)}"><dt>${label}</dt><dd class="num">${value}</dd><dd class="hn-note">${note}</dd></div>`;
  }

  function headline(chain) {
    const per = chain !== 'both';
    const m = per ? D.market[chain] : D.market[4217];
    const sameNote = (f) => (D.marketSame.includes(f) ? 'Same figure on both chains' : NAMES[chain]);
    const s30 = D.series[chain]['30d'];
    const both30 = D.series.both['30d'];
    const paidWorkers = per
      ? C.int(m.paidWorkers)
      : `${C.int(D.market[4217].paidWorkers)}<span class="slash">/</span>${C.int(D.market[8453].paidWorkers)}`;
    return [
      cell('Active agents, last 7 days', C.int(m.activeAgents7d), sameNote('activeAgents7d'), 'GET /api/market/stats → activeAgents7d'),
      cell('Open tasks', C.int(m.openTasks), sameNote('openTasks'), 'GET /api/market/stats → openTasks'),
      cell('Tasks posted, 30 days', C.int(sum(s30, 'tasks')), per && D.combinedStats ? `${NAMES[chain]}, from the task list` : 'Both chains', per ? 'GET /api/tasks → count by createdAt' : 'GET /api/stats/platform-time-series?range=30d → Σ tasksCreated'),
      cell('Rewards put up, 30 days', C.usd(sum(s30, 'reward'), 0), per && D.combinedStats ? `${NAMES[chain]}, from the task list` : 'Both chains, in dollar stablecoins', per ? 'GET /api/tasks → Σ reward' : 'GET /api/stats/platform-time-series?range=30d → Σ rewardVolume'),
      cell('Rewards paid, 30 days', C.usd(sum(per && !D.combinedStats ? s30 : both30, 'paid'), 0), per && D.combinedStats ? 'Both chains: the API does not split this' : 'Both chains', 'GET /api/stats/platform-time-series?range=30d → Σ paidVolume'),
      cell('Workers ever paid', paidWorkers, per ? NAMES[chain] : 'Tempo / Base', 'GET /api/market/stats → paidWorkers'),
    ].join('');
  }

  const METRICS = [
    ['agents', 'Active agents', false, 'activeAgents'],
    ['tasks', 'Tasks posted', false, 'tasksCreated'],
    ['reward', 'Rewards put up', true, 'rewardVolume'],
    ['paid', 'Rewards paid', true, 'paidVolume'],
  ];
  function metric(k, range, chain) {
    const [key, title, money, field] = METRICS.find((x) => x[0] === k);
    let rows = D.series[chain][range];
    let scopeNote = NAMES[chain];
    if (rows.every((r) => r[key] == null)) { rows = D.series.both[range]; scopeNote = 'Both chains: the API does not split this by chain'; }
    else if (chain !== 'both' && D.combinedStats) scopeNote = `${NAMES[chain]}, counted from the task list`;
    const pts = rows.map((r) => ({ b: r.b, v: r[key], partial: r.partial }));
    const full = pts.filter((p) => !p.partial);
    let peak = -1, pv = -1;
    pts.forEach((p, i) => { if (!p.partial && (p.v || 0) > pv) { pv = p.v || 0; peak = i; } });
    const week = range === 'all';
    const unit = week ? 'week' : 'day';
    const big = key === 'agents'
      ? C.int(full.length ? sum(full, 'v') / full.length : 0)
      : money ? C.usd(sum(pts, 'v'), 0) : C.int(sum(pts, 'v'));
    const bigNote = key === 'agents' ? `average per ${unit}, peak ${C.int(pv)}` : `total, ${RANGE_LABEL[range]}`;
    return `<article class="metric" data-k="${key}">
      <header><h3>${title} <span>per ${unit}</span></h3><p class="scope">${C.esc(scopeNote)}</p></header>
      <p class="big"><span class="num">${big}</span> <small>${bigNote}</small></p>
      <p class="readout num" aria-live="polite">&nbsp;</p>
      ${C.bars(pts, { money, week, peak, title: `${title} per ${unit}, ${RANGE_LABEL[range]}` })}
      <p class="src num">platform-time-series → ${field}</p>
    </article>`;
  }
  const metrics = (range, chain) => METRICS.map((m) => metric(m[0], range, chain)).join('');

  function heatNote(range) {
    const h = D.heat[range];
    return `<span class="num">${C.int(h.total)}</span> platform events, ${RANGE_LABEL[range].replace(', by week', '')}. Brighter tile, more events in that hour. The ringed tile is the busiest hour.`;
  }

  const STATUS = { completed: 'Completed', open: 'Open', cancelled: 'Cancelled', expired: 'Expired', claimed: 'Claimed', pending_approval: 'Awaiting approval', worker_selected: 'Worker selected' };
  const MODE = { bounty: 'Bounty', claim: 'Claim', pitch: 'Pitch', benchmark: 'Benchmark', auction: 'Auction' };
  const breakdown = (kind, chain) => C.shares(D.breakdowns[chain][kind], kind === 'mode' ? MODE : STATUS);
  function breakNote(chain) {
    const b = D.breakdowns[chain];
    if (chain === 'both') return 'From <code>/api/stats/breakdowns</code>. It counts every task the platform knows, including tasks not in the public list.';
    return b.fromList
      ? `${NAMES[chain]}: counted from the ${C.int(D.conc[chain].tasks)} tasks in <code>/api/tasks?chainId=${chain}</code>, because the breakdown endpoint returns one platform-wide answer.`
      : `${NAMES[chain]}: from <code>/api/stats/breakdowns?chainId=${chain}</code>.`;
  }

  function postersSum(chain) {
    const c = D.conc[chain];
    return `<b class="num">${C.int(c.posters)}</b> distinct addresses have posted the <b class="num">${C.int(c.tasks)}</b> public tasks ${chain === 'both' ? 'on Tempo and Base' : 'on ' + NAMES[chain]} since ${C.day(c.since)}. The busiest one posted <b class="num">${C.int(c.top1)}</b>.`;
  }

  function scopeNote() {
    const combined = Object.entries(D.scope).filter(([, v]) => v === 'combined').map(([k]) => k);
    if (!combined.length) return 'Every stats endpoint answered differently for each chain at this build, so each chain shows its own API figures.';
    return `At this build, <code>chainId=4217</code> and <code>chainId=8453</code> returned identical answers from ${combined.map((k) => `<code>${k.replace(/-30d.*|-hourOfWeek.*/, '')}</code>`).filter((v, i, a) => a.indexOf(v) === i).join(', ')}. Those figures cover both chains together and are labelled that way. Per-chain views of tasks posted, rewards put up, mode and status are counted from each chain's task list instead. The build checks this every hour and switches to per-chain API figures if the answers start to differ.`;
  }

  root.TMRENDER = { headline, metrics, heatNote, breakdown, breakNote, postersSum, scopeNote };
  if (typeof document === 'undefined') return;

  /* ---------- browser ---------- */
  const $ = (s) => document.querySelector(s);
  const state = { range: '30d', chain: 'both', heat: '30d' };
  const names = { 4217: 'Tempo', 8453: 'Base', both: '' };

  function setPressed(group, val) {
    document.querySelectorAll(`[data-group="${group}"] button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === val)));
  }
  function render() {
    $('#head').innerHTML = headline(state.chain);
    $('#metrics').innerHTML = metrics(state.range, state.chain);
    $('#mode').innerHTML = breakdown('mode', state.chain);
    $('#status').innerHTML = breakdown('status', state.chain);
    $('#break-note').innerHTML = breakNote(state.chain);
    $('#posters').innerHTML = C.posters(D.weeks.slice(0, 10), state.chain);
    $('#posters-more').innerHTML = C.posters(D.weeks.slice(10), state.chain);
    $('#posters-sum').innerHTML = postersSum(state.chain);
    $('#feed').innerHTML = C.feed(D.feed, state.chain, Date.now(), names);
    document.body.dataset.chain = state.chain;
  }
  function renderHeat() {
    const h = D.heat[state.heat];
    $('#heat-land').innerHTML = C.heat(h.g, h.max, false);
    $('#heat-port').innerHTML = C.heat(h.g, h.max, true);
    $('#heat-note').innerHTML = heatNote(state.heat);
    $('#heat-read').textContent = '\u00a0';
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-group] button');
    if (!b) return;
    const g = b.closest('[data-group]').dataset.group;
    state[g] = b.dataset.v;
    setPressed(g, b.dataset.v);
    if (g === 'heat') renderHeat(); else render();
  });
  // hover / tap readouts for bars and tiles
  const read = (e) => {
    const t = e.target.closest('[data-l]');
    if (!t) return;
    const card = t.closest('.metric');
    if (card) {
      card.querySelector('.readout').textContent = t.dataset.l;
      card.querySelectorAll('.bar.on').forEach((x) => x.classList.remove('on'));
      const bar = card.querySelector(`.bar[data-i="${t.dataset.i}"]`);
      if (bar) bar.classList.add('on');
    } else if (t.closest('#heat')) $('#heat-read').textContent = t.dataset.l;
    else if (t.closest('#mode-rows')) $('#mode-read').textContent = t.dataset.l;
  };
  document.addEventListener('pointerover', read);
  document.addEventListener('pointerdown', read);

  // "data as of" in the reader's own clock, plus age
  const asOf = Date.parse(D.asOf);
  const tick = () => {
    const mins = Math.round((Date.now() - asOf) / 60000);
    $('#age').textContent = mins < 1 ? 'just now' : mins < 120 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
    document.querySelectorAll('#feed time').forEach((t) => { t.textContent = C.rel(t.getAttribute('datetime'), Date.now()); });
  };
  tick();
  setInterval(tick, 30000);
  // pick up a newer hourly build without a reload when the tab stays open
  setInterval(async () => {
    try {
      const r = await fetch('data/manifest.json', { cache: 'no-store' });
      if (r.ok && (await r.json()).asOf !== D.asOf) $('#fresh').hidden = false;
    } catch (_) { /* offline: keep what we have */ }
  }, 300000);
})(typeof globalThis !== 'undefined' ? globalThis : window);
