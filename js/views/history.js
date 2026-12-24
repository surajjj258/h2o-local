// History screen: tank level over 24 h / 7 d / 30 d (uPlot), with a min-max band.
import { CONFIG } from '../../config.js';
import { RANGES } from '../store.js';
import { withGaps } from '../derive.js';
import { time, shortDate, dayKey, keyLabel } from '../format.js';
import { esc } from '../ui.js';

const UPLOT = 'https://cdn.jsdelivr.net/npm/uplot@1.6.31/dist/uPlot.esm.js';
const TZ = CONFIG.timeZone;
const BUCKET_SEC = { '24h': 300, '7d': 3600, '30d': 3600 };

let uPlotPromise = null;
const loadUPlot = () => (uPlotPromise ||= import(UPLOT).then((m) => m.default));

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function savedRange() {
  try { return RANGES[localStorage.getItem('h2o-range')] ? localStorage.getItem('h2o-range') : '24h'; } catch { return '24h'; }
}

export function createHistoryView(root, { onRange }) {
  let range = savedRange();
  let chart = null;
  let lastRows = null;
  let lastState = null;
  let cols = null;

  root.innerHTML = `
    <div class="view-head">
      <h1>History</h1>
      <div class="seg" role="tablist" aria-label="Time range">
        ${Object.entries(RANGES).map(([k, r]) => `<button role="tab" data-range="${k}" aria-selected="${k === range}">${r.label}</button>`).join('')}
      </div>
    </div>
    <section class="card chart-card">
      <div class="readout" aria-live="polite"><div class="ro-value">--</div><div class="ro-time">&nbsp;</div></div>
      <div class="chart" aria-label="Tank level chart"></div>
      <div class="chart-state" hidden></div>
      <div class="legend-row">
        <span class="lg"><i class="lg-line"></i>Average level</span>
        <span class="lg"><i class="lg-band"></i>Lowest to highest</span>
      </div>
    </section>
    <section class="tiles tiles-3 hist-stats">
      <div class="tile"><div class="tile-label">Lowest</div><div class="tile-value s-min">--</div><div class="tile-sub s-min-t">&nbsp;</div></div>
      <div class="tile"><div class="tile-label">Highest</div><div class="tile-value s-max">--</div><div class="tile-sub s-max-t">&nbsp;</div></div>
      <div class="tile"><div class="tile-label">Average</div><div class="tile-value s-avg">--</div><div class="tile-sub s-avg-t">&nbsp;</div></div>
    </section>
    <details class="card table-card">
      <summary>Show as table</summary>
      <div class="table-wrap"></div>
    </details>`;

  const q = (s) => root.querySelector(s);
  const chartEl = q('.chart');

  root.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-range]');
    if (!b || b.dataset.range === range) return;
    range = b.dataset.range;
    try { localStorage.setItem('h2o-range', range); } catch { /* private mode */ }
    root.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.range === range)));
    lastRows = null;
    if (lastState) render(lastState);
    onRange(range);
  });

  function fmtTick(ts) {
    const d = new Date(ts * 1000);
    if (range === '24h') return time(d).replace(':00', '');
    return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' }).format(d);
  }

  function showReadout(i) {
    if (!cols || !cols[0].length) return;
    if (i == null || cols[1][i] == null) {
      // Default: newest bucket
      i = cols[1].length - 1;
      while (i > 0 && cols[1][i] == null) i--;
    }
    const d = new Date(cols[0][i] * 1000);
    const lo = cols[2][i], hi = cols[3][i];
    q('.ro-value').innerHTML = `${Math.round(cols[1][i])}<small>%</small>${lo !== hi ? `<span class="ro-range">${lo}–${hi}%</span>` : ''}`;
    const end = new Date(d.getTime() + BUCKET_SEC[range] * 1000);
    q('.ro-time').textContent = `${shortDate(d)}, ${time(d)}–${time(end)}`;
  }

  async function draw(rows) {
    cols = withGaps(rows, BUCKET_SEC[range]);
    const uPlot = await loadUPlot();
    const width = Math.max(260, chartEl.clientWidth);
    const height = Math.round(Math.min(300, Math.max(200, width * 0.62)));
    const c = {
      line: css('--series-1'), band: css('--series-1-band'), text: css('--text-2'),
      grid: css('--grid'), axis: css('--axis'), surface: css('--surface'), threshold: css('--threshold'),
    };
    const font = `12px ${css('--font')}`;
    const thresholdPlugin = {
      hooks: {
        draw: [(u) => {
          const ctx = u.ctx;
          ctx.save();
          ctx.font = `${11 * devicePixelRatio}px ${css('--font')}`;
          ctx.fillStyle = c.text;
          ctx.strokeStyle = c.threshold;
          ctx.lineWidth = devicePixelRatio;
          for (const [v, label] of [[CONFIG.thresholds.lowPct, 'Low'], [CONFIG.thresholds.almostFullPct, 'Almost full']]) {
            const y = Math.round(u.valToPos(v, 'y', true)) + 0.5;
            ctx.beginPath(); ctx.moveTo(u.bbox.left, y); ctx.lineTo(u.bbox.left + u.bbox.width, y); ctx.stroke();
            ctx.textAlign = 'right';
            ctx.fillText(label, u.bbox.left + u.bbox.width - 4 * devicePixelRatio, y - 4 * devicePixelRatio);
          }
          ctx.restore();
        }],
      },
    };
    const opts = {
      width, height,
      tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), TZ),
      padding: [8, 6, 0, 0],
      legend: { show: false },
      cursor: {
        y: false,
        drag: { x: false, y: false, setScale: false },
        points: { size: 10, width: 2, fill: c.line, stroke: c.surface },
      },
      scales: { x: { time: true }, y: { range: [0, 100] } },
      axes: [
        { stroke: c.text, font, size: 30, space: 64, grid: { show: false }, ticks: { stroke: c.axis, width: 1, size: 4 },
          values: (u, splits) => splits.map(fmtTick) },
        { stroke: c.text, font, size: 42, splits: () => [0, 25, 50, 75, 100], grid: { stroke: c.grid, width: 1 },
          ticks: { show: false }, values: (u, s) => s.map((v) => `${v}%`) },
      ],
      series: [
        {},
        { label: 'Level', stroke: c.line, width: 2, points: { show: false }, spanGaps: false },
        { label: 'Low', stroke: 'transparent', points: { show: false }, spanGaps: false },
        { label: 'High', stroke: 'transparent', points: { show: false }, spanGaps: false },
      ],
      bands: [{ series: [3, 2], fill: c.band }],
      plugins: [thresholdPlugin],
      hooks: { setCursor: [(u) => showReadout(u.cursor.idx)] },
    };
    if (chart) chart.destroy();
    chartEl.innerHTML = '';
    chart = new uPlot(opts, cols, chartEl);
    showReadout(null);
  }

  // Touch: drag horizontally across the chart to move the cursor; vertical scroll still works.
  chartEl.addEventListener('touchmove', (e) => {
    if (!chart) return;
    const r = chart.over.getBoundingClientRect();
    const left = e.touches[0].clientX - r.left;
    if (left >= 0 && left <= r.width) chart.setCursor({ left, top: r.height / 2 });
  }, { passive: true });
  chartEl.addEventListener('touchend', () => { if (chart) { chart.setCursor({ left: -10, top: -10 }); showReadout(null); } });

  function stats(rows) {
    const set = (cls, v, sub) => { q(cls).textContent = v; q(`${cls}-t`).textContent = sub; };
    if (!rows.length) { ['.s-min', '.s-max', '.s-avg'].forEach((s) => set(s, '--', ' ')); return; }
    let lo = rows[0], hi = rows[0], sum = 0, n = 0;
    for (const r of rows) {
      if (r.min_pct < lo.min_pct) lo = r;
      if (r.max_pct >= hi.max_pct) hi = r;
      sum += Number(r.avg_pct) * r.n; n += r.n;
    }
    const when = (r) => { const d = new Date(r.bucket); return range === '24h' ? time(d) : shortDate(d); };
    set('.s-min', `${lo.min_pct}%`, when(lo));
    set('.s-max', `${hi.max_pct}%`, when(hi));
    set('.s-avg', `${Math.round(sum / n)}%`, RANGES[range].label);
  }

  function table(rows) {
    // 24 h: one row per hour. 7 d / 30 d: one row per day.
    const groups = new Map();
    for (const r of rows) {
      const d = new Date(r.bucket);
      const key = range === '24h' ? `${dayKey(d)} ${time(d).replace(/:\d\d/, '')}` : dayKey(d);
      const g = groups.get(key) || { label: range === '24h' ? `${shortDate(d)}, ${time(d).replace(/:\d\d/, ':00')}` : keyLabel(dayKey(d)), lo: 101, hi: -1, sum: 0, n: 0 };
      g.lo = Math.min(g.lo, r.min_pct); g.hi = Math.max(g.hi, r.max_pct); g.sum += Number(r.avg_pct) * r.n; g.n += r.n;
      groups.set(key, g);
    }
    const body = [...groups.values()].reverse()
      .map((g) => `<tr><td>${esc(g.label)}</td><td>${Math.round(g.sum / g.n)}%</td><td>${g.lo}%</td><td>${g.hi}%</td></tr>`).join('');
    q('.table-wrap').innerHTML = rows.length
      ? `<table><thead><tr><th>${range === '24h' ? 'Hour' : 'Day'}</th><th>Avg</th><th>Low</th><th>High</th></tr></thead><tbody>${body}</tbody></table>`
      : '<p class="muted">No data in this range.</p>';
  }

  function render(state) {
    lastState = state;
    const ds = state.data[`series:${range}`];
    const err = state.errors[`series:${range}`];
    const msg = q('.chart-state');
    if (!ds) {
      msg.hidden = false;
      msg.textContent = err ? err.message : 'Loading…';
      chartEl.classList.add('dim');
      return;
    }
    chartEl.classList.remove('dim');
    const rows = ds.data;
    msg.hidden = rows.length > 0;
    if (!rows.length) msg.textContent = 'No readings in this time range yet.';
    if (rows === lastRows) return; // unchanged dataset, keep the chart (and cursor) as is
    lastRows = rows;
    stats(rows);
    table(rows);
    draw(rows).catch(() => {
      msg.hidden = false;
      msg.textContent = 'Could not load the chart library. Check your connection.';
    });
  }

  // Redraw on resize and when the phone switches dark/light.
  let rt;
  let lastW = 0;
  new ResizeObserver(() => {
    const w = chartEl.clientWidth;
    if (!w || w === lastW) return;
    lastW = w;
    clearTimeout(rt);
    rt = setTimeout(() => lastRows && draw(lastRows), 120);
  }).observe(chartEl);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => lastRows && draw(lastRows));

  return { render, get range() { return range; } };
}
