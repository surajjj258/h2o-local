// Formatting helpers. Everything shown is in CONFIG.timeZone (Asia/Kolkata).
import { CONFIG } from '../config.js';

const TZ = CONFIG.timeZone;
const LOCALE = 'en-IN';

const fmtCache = new Map();
function fmt(opts) {
  const key = JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, ...opts }));
  return fmtCache.get(key);
}

/** Litres for a percentage of the tank. */
export const litres = (pct) => Math.round((pct * CONFIG.tank.capacityL) / 100);

/** 1234 -> "1,234" */
export const num = (n) => Math.round(n).toLocaleString(LOCALE);

/** "YYYY-MM-DD" of a moment, in the app time zone. */
export function dayKey(d) {
  const p = {};
  for (const part of fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}`;
}

/** Shift a "YYYY-MM-DD" key by n days. */
export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing the given day key. */
export function weekStart(key) {
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(key, -((dow + 6) % 7));
}

/** "2:05 pm" */
export const time = (d) => fmt({ hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(' ', ' ');

/** "Wed 25 Dec" */
export const shortDate = (d) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(d);

/** "Today", "Yesterday" or "Wed 25 Dec" */
export function relDay(d, now = new Date()) {
  const k = dayKey(d);
  const today = dayKey(now);
  if (k === today) return 'Today';
  if (k === addDays(today, -1)) return 'Yesterday';
  return shortDate(d);
}

/** Label for a "YYYY-MM-DD" key, e.g. "Wed 25 Dec". */
export const keyLabel = (key) => shortDate(new Date(`${key}T12:00:00Z`));

/** "just now", "4 min ago", "3 h ago", "2 days ago" */
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** 4500 s -> "1 h 15 min", 420 -> "7 min" */
export function duration(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Sensor uptime: "45 min", "7 h", "3 days" */
export function uptime(sec) {
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))} min`;
  if (sec < 48 * 3600) return `${Math.round(sec / 3600)} h`;
  return `${Math.round(sec / 86400)} days`;
}

/** Wi-Fi quality from RSSI (dBm). */
export function wifi(rssi) {
  if (rssi == null) return { bars: 0, label: 'Unknown' };
  if (rssi >= -55) return { bars: 4, label: 'Excellent' };
  if (rssi >= -67) return { bars: 3, label: 'Good' };
  if (rssi >= -75) return { bars: 2, label: 'Fair' };
  if (rssi >= -85) return { bars: 1, label: 'Weak' };
  return { bars: 0, label: 'Very weak' };
}
