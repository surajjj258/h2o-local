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
import { DESIGN, DESIGNS, DEV_HOST } from './design.js';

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
  if (state.data.live || state.errors.live) hideSplash();
  $('#refresh').classList.toggle('spinning', state.loading > 0);
  $('#refresh').setAttribute('aria-busy', String(state.loading > 0));
  renderBanner();
  for (const t of Object.keys(views)) views[t].render(state);
});
setInterval(() => views.live?.tick(), 10_000);

// ---------- splash ----------
const bootAt = performance.now();
let splashGone = false;
function hideSplash() {
  const s = document.getElementById('splash');
  if (!s || splashGone) return;
  splashGone = true;
  const minMs = DESIGN === 'a' ? 1250 : 1100; // long enough to read, short enough not to annoy
  setTimeout(() => {
    s.classList.add('done');
    setTimeout(() => s.remove(), 600);
  }, Math.max(0, minMs - (performance.now() - bootAt)));
}
setTimeout(hideSplash, 3500); // never keep it up longer than this

// ---------- pull to refresh ----------
// The page follows the finger with resistance, a ring fills up to the trigger
// point, then spins while refreshing and everything springs back.
function setupPullToRefresh() {
  const ind = $('#ptr');
  const page = $('main');
  const MAX = 110, TRIGGER = 70;
  let startY = null, startX = 0, dy = 0, active = false, busy = false;
  const show = (d, dragging) => {
    ind.classList.toggle('dragging', dragging);
    page.classList.toggle('pulling', dragging);
    ind.style.setProperty('--p', String(Math.min(1, d / TRIGGER)));
    ind.style.transform = `translate(-50%, ${d}px)`;
    ind.style.opacity = String(Math.min(1, d / (TRIGGER * 0.6)));
    page.style.transform = d ? `translateY(${d * 0.45}px)` : '';
  };
  addEventListener('touchstart', (e) => {
    if (busy || window.scrollY > 0 || e.touches.length !== 1 || e.target.closest('.chart, .bars, .dev-switch')) { startY = null; return; }
    startY = e.touches[0].clientY; startX = e.touches[0].clientX; dy = 0; active = false;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const ddy = e.touches[0].clientY - startY;
    const ddx = Math.abs(e.touches[0].clientX - startX);
    if (!active && (ddy < 8 || ddx > ddy)) return;
    active = true;
    // Rubber band: easy at first, harder the further you pull.
    dy = MAX * (1 - Math.exp(-Math.max(0, ddy) / (MAX * 1.6)));
    show(dy, true);
    const ready = dy >= TRIGGER;
    if (ready && !ind.classList.contains('ready')) navigator.vibrate?.(8);
    ind.classList.toggle('ready', ready);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (startY == null || !active) { startY = null; return; }
    startY = null;
    if (dy >= TRIGGER) {
      busy = true;
      ind.classList.add('spinning');
      show(TRIGGER * 0.8, false);
      await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
      ind.classList.remove('spinning');
      busy = false;
    }
    ind.classList.remove('ready');
    show(0, false);
  });
}

// ---------- dev: design & scenario switcher (only on this PC / local network) ----------
function setupDevSwitch() {
  if (!DEV_HOST) return;
  const api = sessionStorage.getItem('h2o-api') || '';
  const sc = (api.match(/\/mock\/(\w+)/) || [])[1] || 'real';
  const el = document.createElement('div');
  el.className = 'dev-switch';
  el.innerHTML = `
    <div class="ds-group" role="group" aria-label="Design">${DESIGNS.map((d) =>
      `<a href="?design=${d}${location.hash}" ${d === DESIGN ? 'aria-current="true"' : ''}>${d === 'classic' ? 'Old' : d.toUpperCase()}</a>`).join('')}</div>
    <select aria-label="Data">${['normal', 'filling', 'stale', 'empty', 'down', 'real'].map((s) =>
      `<option value="${s}" ${s === sc ? 'selected' : ''}>${s === 'real' ? 'real data' : s}</option>`).join('')}</select>`;
  el.querySelector('select').addEventListener('change', (e) => {
    const v = e.target.value;
    location.href = `?design=${DESIGN}&api=${v === 'real' ? 'real' : `/mock/${v}`}${location.hash}`;
  });
  document.body.append(el);
  document.body.classList.add('has-dev');
}

// ---------- boot ----------
if (USING_MOCK) $('#mock-badge').hidden = false;
$('#refresh').addEventListener('click', () => refresh());
addEventListener('hashchange', route);
setupPullToRefresh();
setupInstall();
setupDevSwitch();
route();
startTimer();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* the app still works without it */ });
}
