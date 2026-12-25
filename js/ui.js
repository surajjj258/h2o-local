// Small DOM helpers and inline icons.

/** Escape text for safe use inside HTML template strings. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export const $ = (sel, root = document) => root.querySelector(sel);

const S = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const icons = {
  drop: S('<path d="M12 2.7c3.6 4.3 6.5 7.9 6.5 11.3a6.5 6.5 0 0 1-13 0c0-3.4 2.9-7 6.5-11.3Z"/>'),
  history: S('<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 6-7"/>'),
  usage: S('<path d="M5 21V11"/><path d="M12 21V5"/><path d="M19 21v-7"/>'),
  fills: S('<path d="M12 19V7"/><path d="m6 11 6-6 6 6"/><path d="M5 21h14"/>'),
  refresh: S('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/>'),
  up: S('<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>'),
  down: S('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>'),
  check: S('<path d="M20 6 9 17l-5-5"/>'),
  alert: S('<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>'),
  offline: S('<path d="M2 8.8a15 15 0 0 1 4.2-2.6"/><path d="M10.7 5.1A15 15 0 0 1 22 8.8"/><path d="M5 12.9a10 10 0 0 1 3.3-2"/><path d="M15.7 10.5A10 10 0 0 1 19 12.9"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01"/><path d="m2 2 20 20"/>'),
  clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  gauge: S('<path d="M12 14l3.5-3.5"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/>'),
  power: S('<path d="M12 3v9"/><path d="M6.3 6.3a8 8 0 1 0 11.4 0"/>'),
  install: S('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>'),
  share: S('<path d="M12 3v13"/><path d="m7 8 5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
};

/**
 * Animate a number shown in `el` from its previous value (or 0 the first time)
 * to `to`. `fmt` turns the in-between value into text. null shows "--".
 */
const tweens = new WeakMap();
export function countTo(el, to, fmt = (v) => String(Math.round(v)), ms = 900) {
  if (!el) return;
  if (to == null || !Number.isFinite(to)) {
    tweens.delete(el);
    delete el.dataset.v;
    el.textContent = '--';
    return;
  }
  const from = el.dataset.v != null ? Number(el.dataset.v) : 0;
  el.dataset.v = String(to);
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    tweens.delete(el);
    el.textContent = fmt(to);
    return;
  }
  const token = {};
  tweens.set(el, token);
  const t0 = performance.now();
  const step = (now) => {
    if (tweens.get(el) !== token) return;
    const t = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (t < 1) requestAnimationFrame(step);
  };
  el.textContent = fmt(from);
  requestAnimationFrame(step);
}

/** Wi-Fi bars icon, 0..4 bars filled. */
export function wifiBars(bars) {
  const h = [6, 10, 14, 18];
  return `<svg class="wifi-bars" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${h
    .map((hh, i) => `<rect x="${2 + i * 5.5}" y="${21 - hh}" width="3.6" height="${hh}" rx="1.4" class="${i < bars ? 'on' : 'off'}"/>`)
    .join('')}</svg>`;
}
