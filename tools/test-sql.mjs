// Checks the supabase/0*.sql functions against synthetic data with known
// ground truth.   cd tools && node test-sql.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { synthReadings } from './synth.mjs';

const SQL_DIR = fileURLToPath(new URL('../supabase/', import.meta.url));
const files = readdirSync(SQL_DIR).filter((f) => /^0\d\d_.*\.sql$/.test(f)).sort();
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };

const db = new PGlite();
await db.exec(`create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  create table public.readings (id bigint generated always as identity primary key,
    created_at timestamptz not null default now(), percent smallint not null check (percent between 0 and 100),
    distance_cm real not null, rssi smallint, uptime_s bigint);
  create index on public.readings (created_at desc);
  alter table public.readings enable row level security;
  create policy anon_read on public.readings for select to anon using (true);
  grant select on public.readings to anon;`);
for (const pass of [1, 2]) for (const f of files) await db.exec(readFileSync(join(SQL_DIR, f), 'utf8'));
check(true, `applied ${files.join(', ')} twice (re-runnable)`);

const SEED = Number(process.env.SEED || 7);
const rows = synthReadings({ days: 32, seed: SEED });
const truth = rows.truth;
await db.query(`insert into public.readings (created_at, percent, distance_cm, rssi, uptime_s)
  select * from unnest($1::timestamptz[], $2::smallint[], $3::real[], $4::smallint[], $5::bigint[])`,
  [rows.map((r) => r.created_at), rows.map((r) => r.percent), rows.map((r) => r.distance_cm),
   rows.map((r) => r.rssi), rows.map((r) => r.uptime_s)]);
console.log(`      ${rows.length} synthetic rows, ${truth.fills.length} true fills`);
await db.exec('set role anon');

// --- daily_usage vs truth (only complete days; skip day 1 and today)
let t = performance.now();
const usage = (await db.query(`select * from public.daily_usage(30)`)).rows;
const usageMs = performance.now() - t;
check(usage.length === 30, `daily_usage returns 30 days (${usageMs.toFixed(0)} ms)`);
let errSum = 0, n = 0, worst = 0;
for (const u of usage.slice(1, -1)) {
  const key = u.day.toISOString().slice(0, 10);
  const real = truth.usedByDay[key];
  if (!real || u.readings < 1000) continue;
  const est = u.used_pct * 10;
  const err = (est - real) / real;
  errSum += Math.abs(err); n++; worst = Math.max(worst, Math.abs(err));
}
const mape = errSum / n;
console.log(`      usage error vs truth over ${n} days: mean ${(mape * 100).toFixed(1)} %, worst ${(worst * 100).toFixed(1)} %`);
check(mape < 0.15, 'daily usage within 15 % of truth on average (truth includes use during fills, which is invisible)');

// --- fill_events vs truth
t = performance.now();
const fills = (await db.query(`select * from public.fill_events(30)`)).rows;
const fillMs = performance.now() - t;
const cutoff = Date.now() - 30 * 86400e3;
const realFills = truth.fills.filter((f) => f.start >= cutoff && f.endPct - f.startPct >= 10);
console.log(`      fills detected ${fills.length}, true ${realFills.length} (${fillMs.toFixed(0)} ms)`);
let matched = 0, startErr = 0, riseErr = 0;
for (const rf of realFills) {
  const [o0, o1] = truth.outage;
  const inOutage = rf.start < o1 + 60e3 && (rf.end ?? Infinity) > o0 - 60e3;
  const m = inOutage
    ? fills.find((f) => f.data_gap && f.start_at.getTime() <= rf.start + 60e3 && f.end_at.getTime() >= o1)
    : fills.find((f) => Math.abs(f.start_at.getTime() - rf.start) < 5 * 60e3 && !f.data_gap);
  if (m && inOutage) { matched++; console.log('      fill during sensor outage detected and flagged data_gap'); continue; }
  if (!m) {
    const near = fills.reduce((a, f) => (Math.abs(f.start_at - rf.start) < Math.abs(a.start_at - rf.start) ? f : a));
    console.log(`      unmatched true fill ${new Date(rf.start).toISOString()} ${rf.startPct.toFixed(1)}->${rf.endPct.toFixed(1)}; ` +
      `nearest detected ${near.start_at.toISOString()} ${near.start_pct}->${near.end_pct} (end ${near.end_at.toISOString()})`);
    if (process.env.DUMP) {
      const from = new Date(Math.min(near.start_at.getTime(), rf.start) - 20 * 60e3);
      const to = new Date(Math.max(near.end_at.getTime(), rf.end ?? rf.start) + 10 * 60e3);
      const raw = rows.filter((x) => new Date(x.created_at) >= from && new Date(x.created_at) <= to);
      let prev = null;
      console.log('      raw readings (only changes):\n      ' + raw.filter((x) => { const ch = x.percent !== prev; prev = x.percent; return ch; })
        .map((x) => `${x.created_at.slice(11, 16)} ${x.percent}`).join('  '));
      console.log(`      true fills nearby: ${truth.fills.filter((f) => Math.abs(f.start - rf.start) < 6 * 3600e3).map((f) => new Date(f.start).toISOString().slice(11, 16) + ' ' + f.startPct.toFixed(0) + '->' + f.endPct.toFixed(0)).join(', ')}`);
    }
    continue;
  }
  matched++;
  startErr = Math.max(startErr, Math.abs(m.start_at.getTime() - rf.start) / 1000);
  riseErr = Math.max(riseErr, Math.abs(m.rise_pct - (rf.endPct - rf.startPct)));
}
check(matched === realFills.length, `every true fill detected (${matched}/${realFills.length})`);
check(fills.length === realFills.length, 'no false fills');
console.log(`      worst start-time error ${startErr.toFixed(0)} s, worst rise error ${riseErr.toFixed(1)} %`);
check(riseErr <= 4, 'fill rise within 4 % of truth');
const running = truth.fills.some((f) => f.end === null);
check(fills.some((f) => f.in_progress) === running, `in_progress matches truth (pump running at end of data: ${running})`);
const gapFlagged = fills.filter((f) => f.data_gap).length;
const gapTrue = realFills.filter((rf) => rf.start < truth.outage[1] + 60e3 && (rf.end ?? Infinity) > truth.outage[0] - 60e3).length;
check(gapFlagged === gapTrue, `data_gap flagged only for fills during the outage (${gapFlagged}/${gapTrue})`);

// --- level_series
const s24 = (await db.query(`select * from public.level_series(24)`)).rows;
const s30 = (await db.query(`select * from public.level_series(720)`)).rows;
check(s24.length >= 280 && s24.length <= 290, `level_series(24) has ${s24.length} 5-min buckets`);
check(s30.length >= 700 && s30.length <= 722, `level_series(720) has ${s30.length} hourly buckets`);

// --- filling scenario
await db.exec('reset role; truncate public.readings;');
const fr = synthReadings({ days: 2, end: 'filling', seed: 11 });
await db.query(`insert into public.readings (created_at, percent, distance_cm)
  select * from unnest($1::timestamptz[], $2::smallint[], $3::real[])`,
  [fr.map((r) => r.created_at), fr.map((r) => r.percent), fr.map((r) => r.distance_cm)]);
await db.exec('set role anon');
const live = (await db.query(`select * from public.live_status(3, 3)`)).rows[0];
check(live.is_filling === true, `live_status says filling (rise ${live.rise_pct} % in 3 min)`);
const f0 = (await db.query(`select * from public.fill_events(2)`)).rows[0];
check(f0 && f0.in_progress === true, `newest fill is in progress (${f0?.start_pct} % -> ${f0?.end_pct} %)`);

// --- empty table
await db.exec('reset role; truncate public.readings; set role anon;');
const e = (await db.query(`select
  (select count(*) from public.live_status())::int a,
  (select count(*) from public.level_series(24))::int b,
  (select count(*) from public.daily_usage(14))::int c,
  (select sum(used_pct) from public.daily_usage(14))::int c2,
  (select count(*) from public.fill_events(30))::int d`)).rows[0];
check(e.a === 0 && e.b === 0 && e.c === 14 && e.c2 === 0 && e.d === 0, `empty table handled ${JSON.stringify(e)}`);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
