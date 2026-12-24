// App data: fetches datasets, remembers the last good copy, notifies views.
import { CONFIG } from '../config.js';
import { rpc, ApiError } from './api.js';

export const RANGES = {
  '24h': { hours: 24, label: '24 h' },
  '7d': { hours: 168, label: '7 days' },
  '30d': { hours: 720, label: '30 days' },
};

const DATASETS = {
  live: () => rpc('live_status', { p_window_min: CONFIG.filling.windowMin, p_min_rise: CONFIG.filling.minRisePct }),
  usage: () => rpc('daily_usage', { p_days: 30, p_noise_pct: CONFIG.usage.noiseDropPct, p_tz: CONFIG.timeZone }),
  fills: () => rpc('fill_events', { p_days: 30, p_min_rise: CONFIG.fills.minRisePct }),
  'series:24h': () => rpc('level_series', { p_hours: 24 }),
  'series:7d': () => rpc('level_series', { p_hours: 168 }),
  'series:30d': () => rpc('level_series', { p_hours: 720 }),
};

export const state = {
  /** @type {Record<string, {data:any[], fetchedAt:number, cachedAt:number|null}>} */
  data: {},
  /** @type {Record<string, ApiError>} */
  errors: {},
  loading: 0,
  skewMs: 0, // phone clock minus server clock, from the last fresh live_status
};

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn(state));

/** Fetch the given datasets in parallel. Never throws; errors land in state.errors. */
export async function load(keys) {
  state.loading++;
  emit();
  await Promise.all(keys.map(async (key) => {
    try {
      const { data, cachedAt } = await DATASETS[key]();
      const fetchedAt = Date.now();
      state.data[key] = { data, fetchedAt, cachedAt };
      delete state.errors[key];
      if (key === 'live' && !cachedAt && data[0] && Number.isFinite(data[0].age_s)) {
        state.skewMs = fetchedAt - Date.parse(data[0].created_at) - data[0].age_s * 1000;
      }
      if (cachedAt) state.errors[key] = new ApiError(navigator.onLine ? 'unreachable' : 'offline', 'Showing saved data.');
    } catch (e) {
      state.errors[key] = e instanceof ApiError ? e : new ApiError('server', String(e?.message || e));
    }
  }));
  state.loading--;
  emit();
}

/** The most important problem right now, for the banner. */
export function topError() {
  const order = ['offline', 'unreachable', 'auth', 'missing', 'server'];
  const errs = Object.values(state.errors);
  errs.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return errs[0] || null;
}

/** Oldest "saved at" time among datasets served from the offline cache. */
export function cachedSince() {
  const ts = Object.values(state.data).map((d) => d.cachedAt).filter(Boolean);
  return ts.length ? Math.min(...ts) : null;
}
