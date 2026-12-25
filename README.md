# H2O.local

A small phone app (PWA) for the family's 1000 L rooftop water tank. It shows:

- **Live**: how full the tank is (% and litres), whether it's low, normal, almost full or filling right now, when the sensor last reported, its Wi-Fi signal, and a 24-hour sparkline. Refreshes every 30 s; pull down or tap ⟳ to refresh now.
- **History**: the level over 24 hours, 7 days or 30 days.
- **Usage**: litres used today, yesterday, this week and on average, plus daily bars for 14 or 30 days.
- **Fills**: every detected pump run with start time, duration, litres added, start → end %, and fill rate, plus fills and pump time this week.

Anyone with the link can view it. It is read-only and needs no login.

**Live app:** https://surajjj258.github.io/h2o-local/

## How it works

```
ESP32 + JSN-SR04T ──every 60 s (10 s when the level moves ≥3 %)──▶ Supabase (Postgres, Mumbai)
      │                                                              │  SQL functions do the maths
      └──▶ ntfy.sh phone alerts (separate, not part of this app)     ▼
                                              H2O.local (static site on GitHub Pages)
```

- The sensor firmware lives elsewhere. This repo only **reads** `public.readings`.
- All heavy lifting is done by SQL functions in Supabase. The phone never downloads raw rows. Instead it gets a handful of small answers: the newest reading, chart buckets, usage per day, and the list of fills.
- It's plain HTML, CSS and JavaScript (ES modules) with no build step. The only library is [uPlot](https://github.com/leeoniya/uPlot), loaded from jsDelivr for the history chart.

### How the numbers are worked out

| What | How |
|---|---|
| Litres | Level is linear, 0 % = 114 cm, 100 % = 15 cm, so **1 % = 10 L**. |
| Filling now | Level rose by ≥ 3 % within the last 3 minutes and is still higher than a minute ago. |
| Offline | Newest reading is more than 5 minutes old. |
| Usage | Readings are smoothed (median of 3) to remove glitches. A running reference level is kept. Once the level has fallen 2 % or more below it, that drop counts as usage and the reference moves down. Rises (fills) move it up and are never counted. Slow use adds up correctly, and sensor wobble under 2 % is ignored. Water used *while* the pump runs can't be seen. |
| Fills | A sustained rise of ≥ 10 %. Rising readings less than 5 minutes apart form one fill. It starts at the local minimum and ends where the rise stops. Rate = litres added ÷ duration. |

All thresholds live in [`config.js`](config.js).

## Files

```
index.html, css/, js/         the app
config.js                     public settings (Supabase URL, publishable key, thresholds)
manifest.webmanifest, sw.js   PWA: install + offline
icons/                        app icons (SVG source + generated PNGs)
supabase/                     SQL to paste into Supabase (see below)
tools/                        dev-only: local mock server, tests, icon renderer, DB helper
```

**Never put secrets in this repo.** That means the Wi-Fi password, the ESP32 `x-device-key`, the ntfy topic and the database password. `config.js` only holds the *publishable* Supabase key, which is designed to be public: Row Level Security lets it read readings and nothing else. Local secrets go in `.env`, which git ignores.

## Database setup (Supabase)

The `readings` table, its index and its RLS policies already exist. Run these files in this order, in **Supabase → SQL Editor** (paste, then Run). Each one is safe to run again.

| File | What it adds |
|---|---|
| `supabase/001_live_status.sql` | `live_status()`: newest reading + "filling now" |
| `supabase/002_level_series.sql` | `level_series()`: chart data in 5-min / hourly buckets (IST) |
| `supabase/003_daily_usage.sql` | `daily_usage()`: litres used per day |
| `supabase/004_fill_events.sql` | `fill_events()`: detected pump runs |

Optional, one-off scripts:

- `supabase/900_delete_test_rows.sql` deletes junk rows from before a timestamp you fill in. Run step 1 (preview) first, then step 2.
- `supabase/910_retention_optional.sql` is a commented-out plan to keep raw rows for 90 days and hourly aggregates forever. At about 70 MB a year you won't need it for years; the file explains when and how to turn it on.

Or apply the files from the command line (needs Node.js 18+ and the DB password in `.env`, see `.env.example`):

```sh
cd tools
npm install
node db.mjs apply     # runs supabase/0*.sql in order
node db.mjs check     # calls every function through the public API, like the app
```

## Run it locally

Any static web server works:

```sh
python -m http.server 8000
```

Then open http://localhost:8000. The page talks to the real Supabase project.

To work on the app without real data, the dev server serves the app plus a mock database. The mock is real Postgres (PGlite) running this repo's SQL on 30 days of realistic synthetic readings:

```sh
cd tools
npm install
npm run dev
```

| URL | Scenario |
|---|---|
| http://localhost:8080/?api=/mock/normal | normal day |
| http://localhost:8080/?api=/mock/filling | pump running now |
| http://localhost:8080/?api=/mock/stale | sensor offline for 3 h |
| http://localhost:8080/?api=/mock/empty | no readings yet |
| http://localhost:8080/?api=/mock/down | database unreachable |
| http://localhost:8080/?api=/mock/nosql | SQL functions not installed |

Tests:

```sh
cd tools
node test-sql.mjs   # SQL functions vs. known ground truth (fills found, usage accuracy, edge cases)
node smoke.mjs      # every screen x scenario x light/dark in headless Edge/Chrome, plus an offline test
node smoke.mjs --url https://surajjj258.github.io/h2o-local/   # same against the live site
```

To try it on a phone before deploying, open `http://<laptop-ip>:8080` on the same Wi-Fi (the dev server prints the address). Everything works except installing and offline mode, which need real HTTPS (they work on the GitHub Pages URL). The dev server also serves `https://<laptop-ip>:8443` with a self-signed certificate; accept the warning once to get the phone's tilt sensor.

### Designs

There are three visual designs plus the original look. Pick one with `?design=`; the choice is remembered on that phone or browser:

| URL | Design |
|---|---|
| `?design=a` | Homelab console: monospace numbers, teal, `[ OK ]` tags, segmented level bar |
| `?design=b` | Deep water: ocean gradients, glass cards, live water that tilts with the phone |
| `?design=c` | Precision instrument: a dial with fine ticks, graphite and one orange accent |
| `?design=classic` | the original look (default) |

Each design has its own fonts, colours (light and dark), app icon (`icons/a|b|c/`), manifest (`manifest-a|b|c.webmanifest`) and splash screen. The data and logic are shared. On the dev server (this PC or the local network only), a small switcher at the bottom changes the design and the mock scenario, and `compare.html` shows the three side by side. `node tools/make-icons.mjs` regenerates the icons; `node smoke.mjs --designs classic,a,b,c` tests every design.

## Deploy

GitHub Pages serves the repo root of `main`. To deploy:

```sh
git push origin main
```

The site updates about a minute later. Phones that already have the app pick up the new version the next time it's opened (the service worker refreshes in the background, so occasionally it takes two opens). If you change the list of files in `sw.js`, bump `VERSION` there.

## Install on a phone

Send the family the link: **https://surajjj258.github.io/h2o-local/**

**Android (Chrome)**
1. Open the link in Chrome.
2. Tap **Install** on the banner in the app, or Chrome's menu ⋮ → **Add to Home screen** / **Install app**.
3. H2O.local now opens from the home screen like a normal app.

**iPhone (Safari)**
1. Open the link in **Safari** (not Chrome; iOS only lets Safari install web apps).
2. Tap the **Share** button (square with an up arrow).
3. Scroll down and tap **Add to Home Screen**, then **Add**.

The app works offline too: it shows the last data it saw, clearly marked as saved.

## Later: an Android APK

The app is a standard PWA with relative paths and a manifest, so it can be wrapped as an APK later with a Trusted Web Activity ([Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) or [PWABuilder](https://www.pwabuilder.com/)) or with Capacitor. Nothing needs to change in the app for that.
