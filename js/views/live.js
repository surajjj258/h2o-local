// Live screen: tank, level, status, freshness, Wi-Fi, today's use, last fill.
import { CONFIG } from '../../config.js';
import { createTank } from '../tank.js';
import { liveInfo, fillProgress, usageStats } from '../derive.js';
import { ago, time, relDay, num, litres, duration, uptime, wifi, dayKey } from '../format.js';
import { esc, icons, wifiBars } from '../ui.js';

const STATUS_ICON = { filling: icons.up, low: icons.alert, full: icons.check, normal: icons.check, offline: icons.offline };

export function createLiveView(root) {
  root.innerHTML = `
    <section class="card hero" aria-live="polite">
      <div class="hero-tank"></div>
      <div class="hero-read">
        <div class="pct"><span class="pct-num">--</span><span class="pct-unit">%</span></div>
        <div class="litres"><b class="litres-num">--</b> of ${num(CONFIG.tank.capacityL)} L</div>
        <div class="chip" data-status="none"><span class="chip-ic"></span><span class="chip-label">Loading</span></div>
        <div class="fill-eta" hidden></div>
        <div class="updated"><span class="updated-ic">${icons.clock}</span><span class="updated-text">Waiting for data</span></div>
      </div>
    </section>
    <section class="notice stale-notice" role="status" hidden>
      <span class="notice-ic">${icons.offline}</span>
      <div><b>No recent data: sensor or Wi-Fi may be offline</b><span class="stale-detail"></span></div>
    </section>
    <section class="notice empty-notice" hidden>
      <span class="notice-ic">${icons.drop}</span>
      <div><b>No readings yet</b><span>As soon as the sensor uploads its first reading it will show up here.</span></div>
    </section>
    <section class="tiles">
      <div class="tile t-wifi"><div class="tile-label">Wi-Fi signal</div><div class="tile-value"><span class="wifi-ic"></span><span class="wifi-label">--</span></div><div class="tile-sub wifi-sub">&nbsp;</div></div>
      <a class="tile t-used" href="#usage"><div class="tile-label">Used today</div><div class="tile-value used-val">--</div><div class="tile-sub used-sub">&nbsp;</div></a>
      <a class="tile t-fill" href="#fills"><div class="tile-label">Last fill</div><div class="tile-value fill-val">--</div><div class="tile-sub fill-sub">&nbsp;</div></a>
      <div class="tile t-up"><div class="tile-label">Sensor</div><div class="tile-value up-val">--</div><div class="tile-sub up-sub">&nbsp;</div></div>
    </section>
    <a class="card spark-card" href="#history" aria-label="Last 24 hours, open history">
      <div class="spark-head"><span class="tile-label">Last 24 hours</span><span class="tile-sub spark-range">&nbsp;</span></div>
      <div class="spark"></div>
    </a>`;

  const tank = createTank(root.querySelector('.hero-tank'));
  const q = (s) => root.querySelector(s);
  let last = null;

  function render(state) {
    const liveRow = state.data.live?.data?.[0];
    const haveLive = !!state.data.live;
    const info = liveInfo(liveRow, state.skewMs);
    last = state;

    q('.empty-notice').hidden = !(haveLive && info.empty);
    root.classList.toggle('no-data', !haveLive || info.empty);
    if (!haveLive || info.empty) {
      tank.set({ pct: null });
      q('.updated-text').textContent = haveLive ? 'Waiting for the first reading' : (state.errors.live ? 'Retrying automatically' : 'Loading…');
      q('.chip').dataset.status = 'none';
      q('.chip-label').textContent = haveLive ? 'No data' : (state.errors.live ? 'Unavailable' : 'Loading');
      q('.chip-ic').innerHTML = '';
      q('.stale-notice').hidden = true;
      q('.fill-eta').hidden = true;
      return;
    }

    tank.set({ pct: info.pct, filling: info.filling, stale: info.stale });
    root.classList.toggle('is-stale', info.stale);
    q('.pct-num').textContent = info.pct;
    q('.litres-num').textContent = num(info.litres) + ' L';
    q('.chip').dataset.status = info.status.key;
    q('.chip-label').textContent = info.status.label;
    q('.chip-ic').innerHTML = STATUS_ICON[info.status.key];
    tick();

    // Stale banner
    q('.stale-notice').hidden = !info.stale;
    const rd = relDay(info.at);
    const when = rd === 'Today' || rd === 'Yesterday' ? rd.toLowerCase() : `on ${rd}`;
    q('.stale-detail').textContent = ` Last reading ${ago(info.ageMs)} (${when} at ${time(info.at)}). Phone alerts from the sensor also stop until it reconnects.`;

    // Fill progress (rate and ETA from the in-progress fill event)
    const fills = state.data.fills?.data || [];
    const prog = info.filling ? fillProgress(fills[0], info.pct) : null;
    const eta = q('.fill-eta');
    eta.hidden = !prog;
    if (prog) {
      eta.innerHTML = `<b>~${Math.round(prog.lpm)} L/min</b> · ${info.pct >= 100 ? 'full' : `full in ~${Math.max(1, Math.round(prog.etaMin))} min`}`;
    }

    // Wi-Fi
    const w = wifi(info.rssi);
    q('.wifi-ic').innerHTML = wifiBars(info.stale ? 0 : w.bars);
    q('.wifi-label').textContent = info.stale ? 'No signal' : w.label;
    q('.wifi-sub').textContent = info.rssi != null ? `${info.rssi} dBm${info.stale ? ' (last seen)' : ''}` : '';

    // Used today
    const usage = state.data.usage?.data;
    if (usage) {
      const u = usageStats(usage);
      q('.used-val').textContent = u.today == null ? '--' : `${num(u.today)} L`;
      q('.used-sub').textContent = u.avg != null ? `avg ${num(u.avg)} L/day` : 'since midnight';
    }

    // Last fill
    if (state.data.fills) {
      const f = fills[0];
      if (!f) {
        q('.fill-val').textContent = 'None yet';
        q('.fill-sub').textContent = 'in the last 30 days';
      } else if (f.in_progress) {
        q('.fill-val').textContent = `+${num(litres(f.rise_pct))} L`;
        q('.fill-sub').textContent = `running ${duration(f.duration_s)}`;
      } else {
        const d = new Date(f.start_at);
        q('.fill-val').textContent = `+${num(litres(f.rise_pct))} L`;
        q('.fill-sub').textContent = `${dayKey(d) === dayKey(new Date()) ? '' : relDay(d) + ', '}${time(d)}`;
      }
    }

    // Sensor uptime
    q('.up-val').textContent = info.stale ? 'Offline' : 'Online';
    q('.up-sub').textContent = info.uptimeS != null && !info.stale ? `up ${uptime(info.uptimeS)}` : `seen ${ago(info.ageMs)}`;

    sparkline(state.data['series:24h']?.data);
  }

  /** Small level line for the last 24 h. Gaps (sensor offline) break the line. */
  function sparkline(rows) {
    const el = q('.spark');
    if (!rows || !rows.length) { el.innerHTML = ''; q('.spark-range').innerHTML = '&nbsp;'; return; }
    const W = Math.max(200, el.clientWidth || 340), H = 56;
    const t1 = Date.now(), t0 = t1 - 24 * 3600e3;
    const x = (t) => ((t - t0) / (t1 - t0)) * W;
    const y = (p) => 3 + (1 - p / 100) * (H - 6);
    const segs = [];
    let cur = [], prevT = null;
    for (const r of rows) {
      const t = Date.parse(r.bucket);
      if (prevT !== null && t - prevT > 15 * 60e3) { segs.push(cur); cur = []; }
      cur.push([x(t), y(Number(r.avg_pct))]);
      prevT = t;
    }
    segs.push(cur);
    const line = segs.filter((s) => s.length).map((s) => `M${s.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L')}`).join('');
    const area = segs.filter((s) => s.length > 1).map((s) => `M${s[0][0].toFixed(1)},${H}L${s.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L')}L${s[s.length - 1][0].toFixed(1)},${H}Z`).join('');
    const lowY = y(CONFIG.thresholds.lowPct).toFixed(1);
    el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <line class="spark-low" x1="0" x2="${W}" y1="${lowY}" y2="${lowY}"/>
      <path class="spark-area" d="${area}"/><path class="spark-line" d="${line}"/></svg>`;
    const lo = Math.min(...rows.map((r) => r.min_pct)), hi = Math.max(...rows.map((r) => r.max_pct));
    q('.spark-range').textContent = `low ${lo}% · high ${hi}%`;
  }

  /** Refresh only the time-dependent text (called every few seconds). */
  function tick() {
    if (!last) return;
    const row = last.data.live?.data?.[0];
    if (!row) return;
    const info = liveInfo(row, last.skewMs);
    q('.updated-text').innerHTML = `Updated <b>${esc(ago(info.ageMs))}</b> · ${esc(time(info.at))}`;
    if (info.stale !== root.classList.contains('is-stale')) render(last);
  }

  return { render, tick };
}
