// Design C ("Precision instrument"): a 270° dial with fine tick marks, an ink
// value arc and an orange pointer that swings to the level with a slight
// mechanical overshoot. Ticks below the level light up in a sweep. The number
// itself is HTML text laid over the centre of the dial.
import { CONFIG } from '../../config.js';

const C = 160;            // centre of the 320×320 viewBox
const START = 135;        // degrees, 0 % (bottom left), clockwise
const SWEEP = 270;
const R_ARC = 121;
const ang = (v) => START + (SWEEP * v) / 100;
const pt = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const f = (n) => n.toFixed(2);

function arcPath(r, v0, v1) {
  const [x0, y0] = pt(r, ang(v0));
  const [x1, y1] = pt(r, ang(v1));
  const large = (SWEEP * (v1 - v0)) / 100 > 180 ? 1 : 0;
  return `M${f(x0)} ${f(y0)}A${r} ${r} 0 ${large} 1 ${f(x1)} ${f(y1)}`;
}

export function createDialGauge(container) {
  const { lowPct, almostFullPct } = CONFIG.thresholds;
  const ticks = [];
  for (let v = 0; v <= 100; v += 2) {
    const major = v % 10 === 0;
    const [x0, y0] = pt(major ? 128 : 132, ang(v));
    const [x1, y1] = pt(139, ang(v));
    ticks.push(`<line class="dt${major ? ' major' : ''}" data-v="${v}" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}"/>`);
  }
  const labels = [0, 20, 40, 60, 80, 100].map((v) => {
    const [x, y] = pt(110, ang(v));
    return `<text class="dl" x="${f(x)}" y="${f(y)}" dy="3.5">${v}</text>`;
  }).join('');
  const marks = [[lowPct, 'low'], [almostFullPct, 'high']].map(([v, k]) => {
    const [x, y] = pt(146, ang(v));
    return `<circle class="dm dm-${k}" cx="${f(x)}" cy="${f(y)}" r="2.4"/>`;
  }).join('');

  container.innerHTML = `
  <svg class="dial" viewBox="0 0 320 320" role="img" aria-label="Level dial">
    <defs>
      <radialGradient id="dial-face" cx="50%" cy="38%" r="62%">
        <stop offset="0" class="df-0"/><stop offset="1" class="df-1"/>
      </radialGradient>
      <linearGradient id="dial-bezel" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" class="db-0"/><stop offset="1" class="db-1"/>
      </linearGradient>
    </defs>
    <circle class="dial-bezel" cx="${C}" cy="${C}" r="156" fill="url(#dial-bezel)"/>
    <circle class="dial-face" cx="${C}" cy="${C}" r="151" fill="url(#dial-face)"/>
    <path class="dial-track" d="${arcPath(R_ARC, 0, 100)}"/>
    <path class="dial-rise" d="${arcPath(R_ARC, 0, 100)}" pathLength="100"/>
    <path class="dial-value" d="${arcPath(R_ARC, 0, 100)}" pathLength="100"/>
    <g class="dial-ticks">${ticks.join('')}</g>
    ${marks}
    <g class="dial-labels">${labels}</g>
    <g class="dial-pointer">
      <line x1="${C + 104}" y1="${C}" x2="${C + 145}" y2="${C}"/>
      <circle cx="${C + R_ARC}" cy="${C}" r="6.5"/>
      <g class="dial-chev">
        ${[5, 9, 13].map((d, i) => {
          const [x, y] = [C + R_ARC * Math.cos((d * Math.PI) / 180), C + R_ARC * Math.sin((d * Math.PI) / 180)];
          return `<path style="--k:${i}" transform="translate(${f(x)} ${f(y)}) rotate(${d + 90})" d="M-3 2 0 -2 3 2"/>`;
        }).join('')}
      </g>
    </g>
  </svg>`;

  const svg = container.querySelector('svg');
  const value = svg.querySelector('.dial-value');
  const rise = svg.querySelector('.dial-rise');
  const pointer = svg.querySelector('.dial-pointer');
  const tickEls = [...svg.querySelectorAll('.dt')];
  let shown = 0;

  return {
    set({ pct, filling = false, stale = false, status = 'none' }) {
      const v = pct == null ? 0 : Math.max(0, Math.min(100, pct));
      value.style.strokeDashoffset = String(100 - v);
      rise.style.strokeDasharray = `0 ${v} ${100 - v} 100`;
      pointer.style.transform = `rotate(${ang(v)}deg)`;
      for (const t of tickEls) {
        const tv = Number(t.dataset.v);
        const changed = (tv <= v) !== (tv <= shown);
        t.style.transitionDelay = changed ? `${Math.round(Math.abs(tv - shown) * 9)}ms` : '0ms';
        t.classList.toggle('lit', pct != null && tv <= v);
      }
      shown = v;
      svg.dataset.status = status;
      svg.classList.toggle('is-filling', filling && !stale);
      svg.classList.toggle('is-stale', stale);
      svg.classList.toggle('is-empty', pct == null);
      svg.setAttribute('aria-label', pct == null ? 'Level dial, no data' : `Level dial at ${Math.round(v)} percent`);
    },
  };
}
