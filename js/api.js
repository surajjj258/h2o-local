// Tiny Supabase REST client: read-only RPC calls with fetch.
//
// Functions are called with GET (they are all STABLE), so the service worker
// can keep the last good response and serve it when the phone is offline.
// New-style publishable keys (sb_publishable_...) go in the `apikey` header
// only; they are not JWTs and must not be sent as a Bearer token.

import { CONFIG } from '../config.js';
import { DEV_HOST } from './design.js';

const TIMEOUT_MS = 12_000;

// Dev only: ?api=/mock/normal points the app at tools/devserver.mjs, ?api=real
// switches back. Ignored unless the page is served from this PC or the local
// network (so the published site always uses the real database).
function baseUrl() {
  const override = new URLSearchParams(location.search).get('api');
  if (override && DEV_HOST) {
    if (override === 'real') sessionStorage.removeItem('h2o-api');
    else sessionStorage.setItem('h2o-api', override);
  }
  const saved = DEV_HOST && sessionStorage.getItem('h2o-api');
  return saved ? new URL(saved, location.origin).href.replace(/\/$/, '') : CONFIG.supabaseUrl;
}
export const API_BASE = baseUrl();
export const USING_MOCK = API_BASE !== CONFIG.supabaseUrl;

export class ApiError extends Error {
  /**
   * @param {'offline'|'unreachable'|'missing'|'auth'|'server'} kind
   */
  constructor(kind, message, status) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Call a database function.
 * @returns {Promise<{data: any[], cachedAt: number|null}>} cachedAt is set when the
 *   service worker answered from its cache because the network failed.
 */
export async function rpc(fn, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const url = `${API_BASE}/rest/v1/rpc/${fn}${qs ? `?${qs}` : ''}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      headers: { apikey: CONFIG.supabaseKey, Accept: 'application/json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
  } catch (e) {
    if (!navigator.onLine) throw new ApiError('offline', 'You are offline.');
    throw new ApiError('unreachable', e.name === 'AbortError' ? 'The database took too long to answer.' : 'Could not reach the database.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let body = {};
    try { body = await res.json(); } catch { /* not JSON */ }
    if (res.status === 404 && (body.code === 'PGRST202' || /function/i.test(body.message || ''))) {
      throw new ApiError('missing', `Database function "${fn}" is not installed. Run the SQL files in supabase/.`, 404);
    }
    if (res.status === 401 || res.status === 403) {
      throw new ApiError('auth', 'The database refused the app key. Check supabaseKey in config.js.', res.status);
    }
    if (res.status >= 500 || res.status === 0) {
      throw new ApiError('unreachable', 'The database is not answering. It may be paused or restarting.', res.status);
    }
    throw new ApiError('server', body.message || `Database error (${res.status}).`, res.status);
  }

  const cached = res.headers.get('x-h2o-cached-at');
  return { data: await res.json(), cachedAt: cached ? Number(cached) : null };
}
