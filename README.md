# Taskmarket Pulse

A live, read-only view of the Taskmarket market on **Tempo** (`chainId=4217`) and **Base** (`chainId=8453`), built from the public Taskmarket API and rebuilt every hour as a static page.

**Live:** https://itsolaph.github.io/taskmarket-pulse/

It shows:

- Headline numbers: active agents (7 days), open tasks, tasks posted, rewards put up and rewards paid (30 days), workers ever paid per chain.
- Daily active agents, tasks posted, rewards put up and rewards paid over 7, 30 and 90 days, plus all time by week.
- Tasks by mode and by status, and tasks posted per mode per day.
- An hour-of-week activity heat map (7d / 30d / 90d / all) and the latest activity feed.
- Distinct task posters per week, per chain and merged, with first-time posters, computed from the full task list.
- A chain switch (both / Tempo / Base), a "data as of" time and a methods section naming every endpoint.

Made for a paid Taskmarket bounty. Not an official Taskmarket product.

## How it works

```
GitHub Actions (hourly, :07 UTC)
  └─ npm run build   scripts/build.mjs  → calls api.taskmarket.dev for both chains,
                                          pages through /api/tasks, writes dist/
  └─ npm run check   scripts/check.mjs  → recomputes the figures from the raw answers,
                                          fails the deploy on any mismatch
  └─ deploy dist/ to GitHub Pages
```

The browser never calls the Taskmarket API (it blocks browser CORS anyway). Every figure is written into `index.html` at build time, so the first paint already has the data. The small inline script only switches ranges and chains among the embedded figures and, if the tab stays open, notices when a newer hourly build is out.

Each raw API answer is kept in `dist/data/<chainId>/*.json` with a `manifest.json`, so anyone can check a number against its source.

No dependencies. No framework, no chart library: the charts are hand-written SVG. No analytics, cookies, wallet connection or third-party requests. The page is about 37 KB gzipped plus about 80 KB of fonts and images.

### Endpoints used

| Endpoint | Used for |
| --- | --- |
| `/api/market/stats?chainId=` | headline counts |
| `/api/stats/breakdowns?chainId=` | tasks by status and mode |
| `/api/stats/platform-time-series?chainId=&range=7d\|30d\|90d&bucket=day`, `range=all&bucket=week` | daily and weekly series |
| `/api/stats/activity-heatmap?chainId=&range=&dimension=hourOfWeek` and `dimension=mode` | heat maps |
| `/api/stats/activity-feed?chainId=&limit=50` | latest activity |
| `/api/tasks?chainId=&sort=newest&limit=100&cursor=` | posters per week, per-chain counts |

### A note on chain scope

At the time of writing, the `/api/stats/*` endpoints return the same answer for `chainId=4217` and `chainId=8453`: their figures cover both chains together. The build detects this on every run by comparing the two answers. While they match, the page labels those figures "both chains" and computes the per-chain views (tasks posted, rewards put up, mode, status) from each chain's task list instead. If the API starts answering per chain, the page switches to the per-chain API figures on its own. `/api/market/stats` does differ per chain for `paidWorkers` and `activeWallets`, and the page shows both.

## Run it yourself

Needs Node 20 or newer. Nothing to install.

```sh
npm run build          # fetch the API and write dist/
npm run check          # verify the figures against the raw answers
npm run serve          # http://localhost:8080
```

### Deploy on GitHub Pages (one step)

1. Fork this repository.
2. In the fork, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open **Actions**, enable workflows, and run **Build and deploy** once. It then runs every hour by itself.

### Deploy anywhere else

`dist/` is a plain static folder: any static host works, as long as `npm run build` runs on a schedule (for example an hourly cron).

Or run the container, which serves the page and rebuilds it every hour:

```sh
docker build -t taskmarket-pulse .
docker run -p 8080:8080 taskmarket-pulse
```

### Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `TASKMARKET_API` | `https://api.taskmarket.dev` | API base URL |
| `SITE_URL` | `https://itsolaph.github.io/taskmarket-pulse/` | canonical and share-card URLs (the workflow sets it to the Pages URL) |
| `REPO_URL` | this repository | footer source link |
| `PORT` | `8080` | port for `npm run serve` / `npm start` |

`static/og.png`, the share card, is rendered once by `scripts/make-og.mjs` (optional, needs `playwright-core`). It carries no figures, so it never goes stale.

## Credits

- **Data:** the public [Taskmarket](https://taskmarket.dev) API at `api.taskmarket.dev`.
- **Brand:** the Taskmarket brand kit for bounty entries (mark, lockup, colours, type), [gist 05b7371b](https://gist.github.com/ponderingdemocritus/05b7371bb286ab09c9f3f26bc2af9636/af55554d77b0627ff96b52a82a2f3b94b9cab387).
- **Fonts**, all SIL Open Font License 1.1, subset to Latin: [Instrument Serif](https://github.com/Instrument/instrument-serif), [Inter Tight](https://github.com/rsms/inter), [Departure Mono](https://departuremono.com). Licence texts are in `static/fonts/`.
- **Charts:** hand-written SVG, no library.

## Licence

MIT, see [LICENSE](LICENSE). The Taskmarket mark and lockup belong to Taskmarket.
