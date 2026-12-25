// Fills screen: detected pump runs with duration, litres added and rate.
import { fillStats } from '../derive.js';
import { num, litres, time, relDay, duration, dayKey } from '../format.js';
import { esc, icons, countTo } from '../ui.js';

export function createFillsView(root) {
  root.innerHTML = `
    <div class="view-head"><h1>Pump &amp; fills</h1></div>
    <section class="tiles">
      <div class="tile"><div class="tile-label">Fills this week</div><div class="tile-value f-count">--</div><div class="tile-sub">since Monday</div></div>
      <div class="tile"><div class="tile-label">Pump time this week</div><div class="tile-value f-time">--</div><div class="tile-sub f-added">&nbsp;</div></div>
    </section>
    <section class="card list-card">
      <div class="list-head"><h2>Recent fills</h2><span class="muted f-rate"></span></div>
      <div class="fill-list"><p class="muted pad">Loading…</p></div>
    </section>
    <p class="footnote center">A fill is a rise of 10% (about 100 L) or more. It starts at the lowest level before the rise and ends where the rise stops. Pump runs are worked out from the water level; the app has no connection to the pump.</p>`;

  const q = (s) => root.querySelector(s);

  function render(state) {
    lastState = state;
    const ds = state.data.fills;
    if (!ds) {
      if (state.errors.fills) q('.fill-list').innerHTML = `<p class="muted pad">${esc(state.errors.fills.message)}</p>`;
      return;
    }
    const fills = ds.data;
    const st = fillStats(fills);
    countTo(q('.f-count'), st.weekCount);
    q('.f-time').textContent = st.weekPumpS ? duration(st.weekPumpS) : '0 min';
    q('.f-added').textContent = st.weekAddedL ? `${num(st.weekAddedL)} L pumped` : ' ';
    q('.f-rate').textContent = st.avgRate ? `avg ${Math.round(st.avgRate)} L/min` : '';

    if (!fills.length) {
      q('.fill-list').innerHTML = '<p class="muted pad">No fills detected in the last 30 days.</p>';
      return;
    }

    let html = '';
    let lastDay = null;
    const LIMIT = 15;
    const list = showAll ? fills : fills.slice(0, LIMIT);
    for (const f of list) {
      const start = new Date(f.start_at);
      const end = new Date(f.end_at);
      const k = dayKey(start);
      if (k !== lastDay) {
        html += `<h3 class="day-head">${esc(relDay(start))}</h3>`;
        lastDay = k;
      }
      const L = litres(f.rise_pct);
      const rate = f.duration_s > 0 && !f.data_gap ? (L / f.duration_s) * 60 : null;
      const when = f.data_gap
        ? `Between ${esc(time(start))} and ${esc(time(end))}`
        : `${esc(time(start))}${f.in_progress ? '' : ` – ${esc(time(end))}`}`;
      html += `
        <article class="fill${f.in_progress ? ' live' : ''}${f.data_gap ? ' gap' : ''}">
          <div class="fill-ic">${f.data_gap ? icons.offline : icons.fills}</div>
          <div class="fill-main">
            <div class="fill-top">
              <span class="fill-time">${when}</span>
              <span class="fill-l">+${num(L)} L</span>
            </div>
            <div class="fill-meta">
              ${f.in_progress ? '<span class="pill live-pill">Filling now</span>' : ''}
              <span>${f.start_pct}% → ${f.end_pct}%</span>
              ${f.data_gap ? '<span>sensor was offline, exact time unknown</span>' : `<span>${esc(duration(f.duration_s))}</span>`}
              ${rate ? `<span>${Math.round(rate)} L/min</span>` : ''}
            </div>
            <div class="fill-bar" aria-hidden="true"><i style="left:${f.start_pct}%;width:${Math.max(1, f.end_pct - f.start_pct)}%"></i></div>
          </div>
        </article>`;
    }
    if (fills.length > LIMIT) {
      html += `<button class="more-btn" type="button">${showAll ? 'Show fewer' : `Show all ${fills.length} fills (30 days)`}</button>`;
    }
    q('.fill-list').innerHTML = html;
  }

  let showAll = false;
  let lastState = null;
  root.addEventListener('click', (e) => {
    if (!e.target.closest('.more-btn')) return;
    showAll = !showAll;
    if (lastState) render(lastState);
  });

  return { render };
}
