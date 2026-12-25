// Usage screen: litres used today / yesterday / this week / average, plus daily bars.
import { usageStats } from '../derive.js';
import { num, litres, dayKey, keyLabel } from '../format.js';
import { esc, countTo } from '../ui.js';

const fmtL = (v) => `${num(Math.round(v))} L`;

function niceMax(v) {
  if (v <= 0) return 100;
  const steps = [100, 150, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 4000, 5000];
  return steps.find((s) => s >= v * 1.08) || Math.ceil(v / 1000) * 1000;
}

function savedDays() {
  try { return localStorage.getItem('h2o-usage-days') === '30' ? 30 : 14; } catch { return 14; }
}

export function createUsageView(root) {
  let days = savedDays();
  let rows = null;
  let selected = null;
  let grow = true; // bars grow in on first show and when switching 14 d / 30 d

  root.innerHTML = `
    <div class="view-head"><h1>Water use</h1></div>
    <section class="tiles">
      <div class="tile tile-hero"><div class="tile-label">Today</div><div class="tile-value u-today">--</div><div class="tile-sub">since midnight</div></div>
      <div class="tile"><div class="tile-label">Yesterday</div><div class="tile-value u-yest">--</div><div class="tile-sub u-yest-sub">&nbsp;</div></div>
      <div class="tile"><div class="tile-label">This week</div><div class="tile-value u-week">--</div><div class="tile-sub u-week-sub">&nbsp;</div></div>
      <div class="tile"><div class="tile-label">Average per day</div><div class="tile-value u-avg">--</div><div class="tile-sub u-avg-sub">&nbsp;</div></div>
    </section>
    <section class="card chart-card">
      <div class="card-head">
        <div class="readout"><div class="ro-value">--</div><div class="ro-time">&nbsp;</div></div>
        <div class="seg seg-sm" role="tablist" aria-label="Days shown">
          <button role="tab" data-days="14" aria-selected="${days === 14}">14 d</button>
          <button role="tab" data-days="30" aria-selected="${days === 30}">30 d</button>
        </div>
      </div>
      <div class="bars" role="img" aria-label="Daily water use"></div>
      <div class="chart-state" hidden></div>
      <p class="footnote">Counts every drop in level of 2% (about 20 L) or more. Water used while the pump is filling the tank can't be seen.</p>
    </section>
    <details class="card table-card">
      <summary>Show as table</summary>
      <div class="table-wrap"></div>
    </details>`;

  const q = (s) => root.querySelector(s);
  const barsEl = q('.bars');

  root.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-days]');
    if (!b) return;
    days = Number(b.dataset.days);
    try { localStorage.setItem('h2o-usage-days', String(days)); } catch { /* ignore */ }
    root.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(Number(x.dataset.days) === days)));
    selected = null;
    grow = true;
    drawBars();
  });

  function readout(r, isToday) {
    if (!r) { q('.ro-value').textContent = '--'; q('.ro-time').innerHTML = '&nbsp;'; return; }
    q('.ro-value').innerHTML = r.readings ? `${num(litres(r.used_pct))}<small> L</small>` : '<span class="muted">No data</span>';
    q('.ro-time').textContent = `${keyLabel(String(r.day).slice(0, 10))}${isToday ? ' (so far)' : ''}`;
  }

  function drawBars() {
    if (!rows) return;
    const today = dayKey(new Date());
    const shown = rows.slice(-days);
    const W = Math.max(280, barsEl.clientWidth || 320);
    const H = 190, padL = 54, padB = 24, padT = 10;
    const plotW = W - padL - 4, plotH = H - padB - padT;
    const max = niceMax(Math.max(0, ...shown.map((r) => litres(r.used_pct))));
    const slot = plotW / shown.length;
    const gap = 2;
    const bw = Math.max(2, slot - gap);
    const y = (v) => padT + plotH - (v / max) * plotH;
    const avgVals = shown.filter((r) => String(r.day).slice(0, 10) < today && r.readings >= 360);
    const avg = avgVals.length ? avgVals.reduce((s, r) => s + litres(r.used_pct), 0) / avgVals.length : null;
    const css = getComputedStyle(barsEl).getPropertyValue('--bar-radius').trim();
    const R = css === '' ? 4 : Number(css);

    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
    for (const v of [0, max / 2, max]) {
      s += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${padL}" x2="${W - 4}" y1="${y(v) + 0.5}" y2="${y(v) + 0.5}"/>`;
      s += `<text class="tick" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${num(v)} L</text>`;
    }
    const labelEvery = days === 14 ? 2 : 5;
    shown.forEach((r, i) => {
      const key = String(r.day).slice(0, 10);
      const x = padL + i * slot + gap / 2;
      const v = litres(r.used_pct);
      const isToday = key === today;
      const sel = selected === key;
      if (!r.readings) {
        s += `<circle class="bar-nodata" cx="${x + bw / 2}" cy="${y(0) - 3}" r="1.6"/>`;
      } else if (v > 0) {
        const top = y(v), h = y(0) - top, rad = Math.min(R, bw / 2, h);
        s += `<path class="bar${isToday ? ' today' : ''}${sel ? ' sel' : ''}" style="--i:${i}" d="M${x},${y(0)} V${top + rad} q0,${-rad} ${rad},${-rad} H${x + bw - rad} q${rad},0 ${rad},${rad} V${y(0)} Z"/>`;
      }
      if ((shown.length - 1 - i) % labelEvery === 0) {
        s += `<text class="tick" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${isToday ? 'Today' : Number(key.slice(8))}</text>`;
      }
      s += `<rect class="hit" data-key="${key}" x="${padL + i * slot}" y="${padT}" width="${slot}" height="${plotH + padB}"/>`;
    });
    if (avg) {
      s += `<line class="avg" x1="${padL}" x2="${W - 4}" y1="${y(avg) + 0.5}" y2="${y(avg) + 0.5}"/>`;
      s += `<text class="tick avg-label" x="${padL + 4}" y="${y(avg) - 5}">avg ${num(avg)} L</text>`;
    }
    s += '</svg>';
    barsEl.innerHTML = s;
    if (grow) {
      grow = false;
      barsEl.classList.add('reveal');
      clearTimeout(barsEl._t);
      barsEl._t = setTimeout(() => barsEl.classList.remove('reveal'), 1600);
    }

    const selRow = shown.find((r) => String(r.day).slice(0, 10) === selected) || shown[shown.length - 1];
    readout(selRow, String(selRow.day).slice(0, 10) === today);
  }

  barsEl.addEventListener('click', (e) => {
    const hit = e.target.closest('.hit');
    if (!hit) return;
    selected = selected === hit.dataset.key ? null : hit.dataset.key;
    drawBars();
  });

  let lastW = 0;
  new ResizeObserver(() => {
    const w = barsEl.clientWidth;
    if (w && w !== lastW) { lastW = w; drawBars(); }
  }).observe(barsEl);

  function render(state) {
    const ds = state.data.usage;
    const msg = q('.chart-state');
    if (!ds) {
      msg.hidden = false;
      msg.textContent = state.errors.usage ? state.errors.usage.message : 'Loading…';
      return;
    }
    rows = ds.data;
    const hasAny = rows.some((r) => r.readings > 0);
    msg.hidden = hasAny;
    if (!hasAny) msg.textContent = 'No readings in the last 30 days yet.';

    const u = usageStats(rows);
    countTo(q('.u-today'), u.today, fmtL);
    countTo(q('.u-yest'), u.yesterday, fmtL);
    q('.u-yest-sub').textContent = u.yesterday != null && u.avg ? `${u.yesterday >= u.avg ? '+' : '−'}${num(Math.abs(u.yesterday - u.avg))} L vs avg` : ' ';
    countTo(q('.u-week'), u.week, fmtL);
    q('.u-week-sub').textContent = `Mon–today, ${u.weekDays} day${u.weekDays === 1 ? '' : 's'}`;
    countTo(q('.u-avg'), u.avg, fmtL);
    q('.u-avg-sub').textContent = u.avgDays ? `over ${u.avgDays} full day${u.avgDays === 1 ? '' : 's'}` : 'needs a full day';
    drawBars();

    const today = dayKey(new Date());
    q('.table-wrap').innerHTML = `<table><thead><tr><th>Day</th><th>Used</th></tr></thead><tbody>${[...rows].reverse()
      .map((r) => {
        const k = String(r.day).slice(0, 10);
        return `<tr><td>${esc(keyLabel(k))}${k === today ? ' (today)' : ''}</td><td>${r.readings ? `${num(litres(r.used_pct))} L` : '<span class="muted">no data</span>'}</td></tr>`;
      }).join('')}</tbody></table>`;
  }

  return { render };
}
