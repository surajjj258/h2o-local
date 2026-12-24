// Pure functions that turn API rows into what the screens show.
import { CONFIG } from '../config.js';
import { dayKey, addDays, weekStart, litres } from './format.js';

/**
 * Live status from the live_status row.
 * @param {object|undefined} row  first row of live_status
 * @param {number} skewMs  phone clock minus server clock
 */
export function liveInfo(row, skewMs = 0, now = Date.now()) {
  if (!row) return { empty: true };
  const at = new Date(row.created_at);
  const ageMs = Math.max(0, now - skewMs - at.getTime());
  const stale = ageMs > CONFIG.live.staleAfterMin * 60_000;
  const pct = row.percent;
  let status;
  if (stale) status = { key: 'offline', label: 'Offline' };
  else if (row.is_filling) status = { key: 'filling', label: 'Filling now' };
  else if (pct < CONFIG.thresholds.lowPct) status = { key: 'low', label: 'Low' };
  else if (pct >= CONFIG.thresholds.almostFullPct) status = { key: 'full', label: 'Almost full' };
  else status = { key: 'normal', label: 'Normal' };
  return {
    empty: false, at, ageMs, stale, pct, litres: litres(pct),
    rssi: row.rssi, uptimeS: row.uptime_s, filling: !!row.is_filling && !stale, status,
  };
}

/** Rate and ETA of a fill in progress, from the newest fill_events row. */
export function fillProgress(fill, pctNow) {
  if (!fill || !fill.in_progress || fill.duration_s < 30) return null;
  const lpm = (litres(fill.rise_pct) / fill.duration_s) * 60;
  if (lpm <= 0) return null;
  const etaMin = Math.max(0, (litres(100 - pctNow) / lpm));
  return { lpm, etaMin };
}

const usableDay = (r) => r.readings >= 360; // at least ~6 h of data

/** Usage numbers (litres) from daily_usage rows. */
export function usageStats(rows, now = new Date()) {
  const today = dayKey(now);
  const byDay = new Map(rows.map((r) => [String(r.day).slice(0, 10), r]));
  const L = (k) => (byDay.get(k) ? litres(byDay.get(k).used_pct) : null);
  const monday = weekStart(today);
  let week = 0;
  for (let k = monday; k <= today; k = addDays(k, 1)) week += L(k) ?? 0;
  const full = rows.filter((r) => String(r.day).slice(0, 10) < today && usableDay(r));
  const avg = full.length ? full.reduce((s, r) => s + litres(r.used_pct), 0) / full.length : null;
  return {
    today: L(today),
    yesterday: byDay.get(addDays(today, -1))?.readings ? L(addDays(today, -1)) : null,
    week,
    weekDays: Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${monday}T12:00:00Z`)) / 864e5) + 1,
    avg,
    avgDays: full.length,
  };
}

/** Week totals for fills (newest-first fill_events rows). */
export function fillStats(fills, now = new Date()) {
  const monday = weekStart(dayKey(now));
  const week = fills.filter((f) => dayKey(new Date(f.start_at)) >= monday);
  // Fills that span a sensor outage have unknown timing: count them, but keep
  // them out of pump time and the average rate.
  const done = fills.filter((f) => !f.in_progress && !f.data_gap && f.duration_s > 0);
  const rate = done.length
    ? done.reduce((s, f) => s + litres(f.rise_pct), 0) / (done.reduce((s, f) => s + f.duration_s, 0) / 60)
    : null;
  return {
    weekCount: week.length,
    weekPumpS: week.filter((f) => !f.data_gap).reduce((s, f) => s + f.duration_s, 0),
    weekAddedL: week.reduce((s, f) => s + litres(f.rise_pct), 0),
    avgRate: rate,
  };
}

/** Insert nulls where buckets are missing so the chart shows gaps, not lines across outages. */
export function withGaps(rows, bucketSec) {
  const xs = [], avg = [], lo = [], hi = [];
  let prev = null;
  for (const r of rows) {
    const t = Date.parse(r.bucket) / 1000;
    if (prev !== null && t - prev > bucketSec * 2.5) {
      xs.push(prev + bucketSec); avg.push(null); lo.push(null); hi.push(null);
    }
    xs.push(t); avg.push(Number(r.avg_pct)); lo.push(r.min_pct); hi.push(r.max_pct);
    prev = t;
  }
  return [xs, avg, lo, hi];
}
