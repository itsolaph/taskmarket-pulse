/* Shared renderers. Runs in Node at build time (first paint is pre-rendered)
   and in the browser for range / chain switches. Every function returns a string. */
(function (root) {
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const int = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
  const usd = (n, dp) => {
    if (n == null) return '–';
    const d = dp != null ? dp : (Math.abs(n) >= 1000 ? 0 : 2);
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const short = (n, money) => {
    if (n == null) return '–';
    const p = money ? '$' : '';
    const a = Math.abs(n);
    if (a >= 1e6) return p + (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    if (a >= 1e4) return p + Math.round(n / 1e3) + 'k';
    if (a >= 1e3) return p + (n / 1e3).toFixed(1) + 'k';
    return p + (money && a < 100 && a % 1 ? n.toFixed(2) : Math.round(n));
  };
  const day = (iso) => { // "2026-11-24" -> "24 Nov"
    const [, m, d] = iso.slice(0, 10).split('-');
    return +d + ' ' + MONTHS[+m - 1];
  };
  const addr = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const rel = (iso, now) => {
    const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  };
  const nice = (max) => {
    if (max <= 0) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(max)));
    const f = max / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  };

  /* Column chart. rows: [{b: bucket, v: value}], last bucket may be partial (today).
     Bars live in a stretchable SVG; axis labels are HTML so text never scales with it. */
  function bars(rows, opt) {
    const W = 600, H = 160;
    const vals = rows.map((r) => (r.v == null ? 0 : r.v));
    const top = nice(Math.max(...vals, 0));
    const n = rows.length;
    const slot = W / Math.max(n, 1);
    const gap = n > 60 ? 0.25 * slot : n > 20 ? 0.22 * slot : 0.18 * slot;
    const bw = Math.max(0.6, slot - gap);
    const fmt = opt.money ? (v) => short(v, true) : (v) => short(v);
    let g = '', yl = '';
    for (let i = 0; i <= 2; i++) {
      const y = H - (H * i) / 2;
      g += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" class="gl"/>`;
      yl += `<span style="bottom:${50 * i}%">${fmt((top * i) / 2)}</span>`;
    }
    let b = '';
    rows.forEach((r, i) => {
      const v = r.v == null ? 0 : r.v;
      const h = top ? Math.max(v > 0 ? 1.5 : 0, (v / top) * H) : 0;
      const x = i * slot + gap / 2;
      const cls = r.partial ? 'bar part' : i === opt.peak ? 'bar pk' : 'bar';
      const label = `${opt.week ? 'Week of ' : ''}${day(r.b)}${r.partial ? ' (so far)' : ''}: ${opt.money ? usd(v) : int(v)}`;
      b += `<rect class="${cls}" x="${x.toFixed(2)}" y="${(H - h).toFixed(2)}" width="${bw.toFixed(2)}" height="${h.toFixed(2)}" data-i="${i}"/>`;
      b += `<rect class="hit" x="${(i * slot).toFixed(2)}" y="0" width="${slot.toFixed(2)}" height="${H}" data-i="${i}" data-l="${esc(label)}"><title>${esc(label)}</title></rect>`;
    });
    const xl = n ? `<span>${day(rows[0].b)}</span><span>${day(rows[Math.floor((n - 1) / 2)].b)}</span><span>${day(rows[n - 1].b)}</span>` : '';
    return `<div class="chartbox"><svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(opt.title)}" preserveAspectRatio="none">${g}${b}</svg>` +
      `<div class="yax num" aria-hidden="true">${yl}</div><div class="xax num" aria-hidden="true">${xl}</div></div>`;
  }

  /* Hour-of-week grid. grid[d][h] counts, d=0 Sunday. portrait = hours as rows. */
  function heat(grid, max, portrait) {
    // landscape: square tiles; portrait (phones): wide, short tiles so 24 hours stay one screen tall
    const cw = portrait ? 40 : 22, ch = portrait ? 12 : 22, gap = portrait ? 4 : 5;
    const lab = portrait ? 26 : 38, top = portrait ? 20 : 22;
    const cols = portrait ? 7 : 24, rowsN = portrait ? 24 : 7;
    const W = lab + cols * (cw + gap), H = top + rowsN * (ch + gap);
    let peak = { d: 0, h: 0, c: -1 };
    grid.forEach((r, d) => r.forEach((c, h) => { if (c > peak.c) peak = { d, h, c }; }));
    let s = '';
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const c = grid[d][h] || 0;
        const x = lab + (portrait ? d : h) * (cw + gap);
        const y = top + (portrait ? h : d) * (ch + gap);
        const t = max ? Math.pow(c / max, 0.8) : 0;
        const isPeak = c > 0 && d === peak.d && h === peak.h;
        const label = `${DAYS[d]} ${String(h).padStart(2, '0')}:00 UTC: ${int(c)} events`;
        const fill = isPeak ? '' : c ? ` style="fill-opacity:${(0.05 + 0.95 * t).toFixed(3)}"` : '';
        s += `<rect class="${isPeak ? 'pk' : c ? 'on' : 'off'}" x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${portrait ? 4 : 6}"${fill} data-l="${esc(label)}"><title>${esc(label)}</title></rect>`;
      }
    }
    let lbl = '';
    for (let d = 0; d < 7; d++) {
      lbl += portrait
        ? `<text x="${lab + d * (cw + gap) + cw / 2}" y="12" text-anchor="middle" class="ax">${DAYS[d]}</text>`
        : `<text x="0" y="${top + d * (ch + gap) + 15}" class="ax">${DAYS[d]}</text>`;
    }
    for (let h = 0; h < 24; h += portrait ? 3 : 3) {
      lbl += portrait
        ? `<text x="0" y="${top + h * (ch + gap) + 10}" class="ax">${String(h).padStart(2, '0')}</text>`
        : `<text x="${lab + h * (cw + gap)}" y="12" class="ax">${String(h).padStart(2, '0')}</text>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" class="heat ${portrait ? 'port' : 'land'}" role="img" aria-label="Activity by hour of week, UTC">${lbl}${s}</svg>`;
  }

  /* Mode-by-day tile rows. */
  function modeRows(mh) {
    const cell = 22, gap = 5, lab = 92, n = mh.cols.length;
    const W = lab + n * (cell + gap), H = mh.rows.length * (cell + gap) + 22;
    let s = '';
    mh.rows.forEach((m, r) => {
      s += `<text x="0" y="${r * (cell + gap) + 15}" class="ax">${esc(m)}</text>`;
      mh.cols.forEach((c, i) => {
        const v = (mh.v[m] && mh.v[m][i]) || 0;
        const t = mh.max ? Math.sqrt(v / mh.max) : 0; // sqrt keeps the rare modes (pitch, auction) visible
        const label = `${esc(m)}, ${day(c)}: ${int(v)} tasks posted`;
        s += `<rect class="${v ? 'on' : 'off'}" x="${lab + i * (cell + gap)}" y="${r * (cell + gap)}" width="${cell}" height="${cell}" rx="6"${v ? ` style="fill-opacity:${(0.3 + 0.7 * t).toFixed(3)}"` : ''} data-l="${label}"><title>${label}</title></rect>`;
      });
    });
    const yb = mh.rows.length * (cell + gap) + 16;
    s += `<text x="${lab}" y="${yb}" class="ax">${day(mh.cols[0])}</text><text x="${W - gap}" y="${yb}" class="ax" text-anchor="end">${day(mh.cols[n - 1])}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" style="--w:${W}px" class="mode-rows" role="img" aria-label="Tasks posted per mode per day">${s}</svg>`;
  }

  /* Horizontal share bars for a breakdown. items: [{k, c}] */
  function shares(items, labels) {
    const total = items.reduce((a, x) => a + x.c, 0) || 1;
    const max = Math.max(...items.map((x) => x.c), 1);
    return '<ul class="shares">' + items.map((x) => {
      const pct = (100 * x.c) / total;
      return `<li><span class="sk">${esc((labels && labels[x.k]) || x.k)}</span>` +
        `<span class="sb"><i style="width:${((100 * x.c) / max).toFixed(2)}%"></i></span>` +
        `<span class="sv num">${int(x.c)}</span><span class="sp num">${pct < 1 && pct > 0 ? '<1' : Math.round(pct)}%</span></li>`;
    }).join('') + `</ul><p class="tot">Total <span class="num">${int(total)}</span></p>`;
  }

  /* Weekly distinct posters ledger: rows newest first. */
  function posters(weeks, chain) {
    const max = Math.max(1, ...weeks.map((w) => Math.max(w.t, w.b)));
    const row = (w) => {
      const dim = (k) => (chain !== 'both' && chain !== k ? ' dim' : '');
      return `<tr><th scope="row">${day(w.w)}${w.partial ? '<small> so far</small>' : ''}</th>` +
        `<td class="pbar${dim('4217')}"><div><b style="width:${((100 * w.t) / max).toFixed(1)}%"><i class="t"></i></b><span class="num">${w.t}</span></div></td>` +
        `<td class="pbar${dim('8453')}"><div><b style="width:${((100 * w.b) / max).toFixed(1)}%"><i class="b"></i></b><span class="num">${w.b}</span></div></td>` +
        `<td class="num pall">${w.all}</td><td class="num pnew">${w.n}</td></tr>`;
    };
    return weeks.map(row).join('');
  }

  const FEED_VERB = {
    task_created: 'posted', task_submitted: 'submitted to', task_claimed: 'claimed',
    task_completed: 'completed', task_accepted: 'accepted work on', task_paid: 'was paid for',
    task_rated: 'rated', task_cancelled: 'cancelled', pitch_submitted: 'pitched for', bid_placed: 'bid on',
  };
  // Every API-sourced string below passes through esc() before it reaches innerHTML.
  function feed(items, chain, now, names) {
    const list = items.filter((x) => chain === 'both' || String(x.chainId) === chain).slice(0, 24);
    if (!list.length) {
      return `<li class="empty">No ${esc(names[chain] || '')} events in the latest ${items.length} platform events. The feed returns the newest events first, so a quiet chain can be absent from it.</li>`;
    }
    return list.map((x) => {
      const verb = FEED_VERB[x.type] || x.type.replace(/_/g, ' ');
      const who = `<span class="num">${esc(addr(x.actor))}</span>${x.actorAgentId ? ` <span class="aid">agent #${esc(x.actorAgentId)}</span>` : ''}`;
      const amt = x.amount ? ` <b class="num">${usd(x.amount)}</b>` : '';
      const url = esc(`https://taskmarket.dev/tasks/${encodeURIComponent(x.taskId)}?chain=${encodeURIComponent(x.chainId)}`);
      return `<li><time class="num" datetime="${esc(x.timestamp)}">${rel(x.timestamp, now)}</time>` +
        `<p>${who} ${esc(verb)}${amt} <a href="${url}" rel="noopener">${esc((x.title || '').slice(0, 90))}${(x.title || '').length > 90 ? '…' : ''}</a></p>` +
        `<span class="chip c${x.chainId}">${esc(names[x.chainId] || x.chainId)}</span></li>`;
    }).join('');
  }

  root.TMC = { esc, int, usd, short, day, addr, rel, bars, heat, modeRows, shares, posters, feed, DAYS };
})(typeof globalThis !== 'undefined' ? globalThis : window);
