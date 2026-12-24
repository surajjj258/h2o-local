// H2O.local app shell: tabs, refresh loop, error banner, pull-to-refresh.
import { CONFIG } from '../config.js';
import { state, load, subscribe, topError, cachedSince } from './store.js';
import { USING_MOCK } from './api.js';
import { createLiveView } from './views/live.js';
import { createHistoryView } from './views/history.js';
import { createUsageView } from './views/usage.js';
import { createFillsView } from './views/fills.js';
import { time, ago } from './format.js';
import { esc, icons, $ } from './ui.js';
import { setupInstall } from './install.js';

const TABS = ['live', 'history', 'usage', 'fills'];
const views = {};
let current = null;

// ---------- views (created lazily on first visit) ----------
function view(tab) {
  if (!views[tab]) {
    const el = $(`#view-${tab}`);
    if (tab === 'live') views.live = createLiveView(el);
    if (tab === 'history') views.history = createHistoryView(el, { onRange: () => refresh() });
    if (tab === 'usage') views.usage = createUsageView(el);
    if (tab === 'fills') views.fills = createFillsView(el);
  }
  return views[tab];
}

function keysFor(tab) {
  const keys = ['live', 'usage', 'fills'];
  if (tab === 'live') keys.push('series:24h');
  if (tab === 'history') keys.push(`series:${view('history').range}`);
  return keys;
}

// ---------- routing ----------
function route() {
  const tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'live';
  if (tab === current) return;
  current = tab;
  for (const t of TABS) {
    $(`#view-${t}`).hidden = t !== tab;
    const link = $(`.nav a[data-tab="${t}"]`);
    if (t === tab) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  view(tab).render(state);
  window.scrollTo({ top: 0 });
  const stale = keysFor(tab).some((k) => !state.data[k] || Date.now() - state.data[k].fetchedAt > CONFIG.live.refreshSec * 1000);
  if (stale) refresh();
}

// ---------- refresh ----------
let inflight = null;
export function refresh() {
  if (inflight) return inflight;
  inflight = load(keysFor(current)).finally(() => { inflight = null; });
  return inflight;
}

let timer = null;
function startTimer() {
  stopTimer();
  timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, CONFIG.live.refreshSec * 1000);
}
function stopTimer() { if (timer) clearInterval(timer); timer = null; }

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { refresh(); startTimer(); } else stopTimer();
});
addEventListener('online', () => refresh());
addEventListener('offline', () => renderBanner());

// ---------- banner ----------
function renderBanner() {
  const b = $('#banner');
  const err = topError();
  const offline = !navigator.onLine;
  const since = cachedSince();
  let html = '';
  if (offline || err?.kind === 'offline') {
    html = `${icons.offline}<div><b>You're offline.</b> ${since ? `Showing data saved ${esc(ago(Date.now() - since))}.` : 'Connect to the internet to see the tank.'}</div>`;
  } else if (err?.kind === 'unreachable') {
    html = `${icons.alert}<div><b>Can't reach the database.</b> It may be paused or restarting. ${since ? `Showing data saved at ${esc(time(new Date(since)))}. ` : ''}Retrying every ${CONFIG.live.refreshSec} s.</div>`;
  } else if (err?.kind === 'missing') {
    html = `${icons.alert}<div><b>Database not set up yet.</b> ${esc(err.message)}</div>`;
  } else if (err) {
    html = `${icons.alert}<div><b>Something went wrong.</b> ${esc(err.message)}</div>`;
  }
  b.innerHTML = html;
  b.hidden = !html;
}

// ---------- render loop ----------
subscribe(() => {
  $('#refresh').classList.toggle('spinning', state.loading > 0);
  $('#refresh').setAttribute('aria-busy', String(state.loading > 0));
  renderBanner();
  for (const t of Object.keys(views)) views[t].render(state);
});
setInterval(() => views.live?.tick(), 10_000);

// ---------- pull to refresh ----------
function setupPullToRefresh() {
  const ind = $('#ptr');
  const MAX = 96, TRIGGER = 64;
  let startY = null, startX = 0, dy = 0, active = false;
  addEventListener('touchstart', (e) => {
    if (window.scrollY > 0 || e.touches.length !== 1 || e.target.closest('.chart, .bars')) { startY = null; return; }
    startY = e.touches[0].clientY; startX = e.touches[0].clientX; dy = 0; active = false;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const ddy = e.touches[0].clientY - startY;
    const ddx = Math.abs(e.touches[0].clientX - startX);
    if (!active && (ddy < 8 || ddx > ddy)) return;
    active = true;
    dy = Math.min(MAX, ddy * 0.5);
    ind.style.transform = `translate(-50%, ${dy}px) rotate(${dy * 4}deg)`;
    ind.style.opacity = String(Math.min(1, dy / TRIGGER));
    ind.classList.toggle('ready', dy >= TRIGGER);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (startY == null || !active) { startY = null; return; }
    startY = null;
    if (dy >= TRIGGER) {
      ind.classList.add('spinning');
      ind.style.transform = 'translate(-50%, 56px)';
      await refresh();
      ind.classList.remove('spinning');
    }
    ind.style.transform = '';
    ind.style.opacity = '0';
    ind.classList.remove('ready');
  });
}

// ---------- boot ----------
if (USING_MOCK) $('#mock-badge').hidden = false;
$('#refresh').addEventListener('click', () => refresh());
addEventListener('hashchange', route);
setupPullToRefresh();
setupInstall();
route();
startTimer();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* the app still works without it */ });
}
