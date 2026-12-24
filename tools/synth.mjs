// Synthetic tank readings that follow the real firmware's upload rule:
// sample every 10 s, upload every 60 s, or early when the level moved >= 3 %.
// Used only by the local dev server; never touches Supabase.

const MIN = 60_000;
const IST_OFFSET_MIN = 330;

// Deterministic PRNG so screenshots are reproducible.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function istHour(ms) {
  return (((ms / MIN + IST_OFFSET_MIN) / 60) % 24 + 24) % 24;
}

// Litres per minute used at a given IST hour (baseline, before bursts).
function baseUseLpm(h) {
  if (h >= 6 && h < 9) return 1.3;
  if (h >= 9 && h < 12) return 0.45;
  if (h >= 12 && h < 14) return 0.5;
  if (h >= 14 && h < 18) return 0.2;
  if (h >= 18 && h < 22) return 0.8;
  if (h >= 22 || h < 1) return 0.15;
  return 0.03;
}

/**
 * @param {object} o
 * @param {number} o.days       history length
 * @param {number} o.endAgoMin  last reading this many minutes before now (stale scenario)
 * @param {'normal'|'filling'} o.end  state at the end of the series
 */
export function synthReadings({ days = 32, endAgoMin = 0, end = 'normal', seed = 7 } = {}) {
  const rand = rng(seed);
  const now = Date.now();
  const endT = now - endAgoMin * MIN;
  let t = endT - days * 24 * 60 * MIN;
  const STEP = 10_000;

  let level = 62; // litres-percent as float
  let filling = false;
  let fillTarget = 100;
  let burst = 0; // remaining ms of a high-use burst (shower, washing machine)
  let lastUp = null;
  let lastUpPct = null;
  let uptime = 0;
  let morningFillDone = -1;
  const out = [];
  const truth = { usedByDay: {}, fills: [] }; // ground truth for tests
  let curFill = null;

  // A 3-hour Wi-Fi outage ~10 days ago, to exercise chart gaps.
  const gapFrom = endT - 10 * 24 * 60 * MIN;
  const gapTo = gapFrom + 3 * 60 * MIN;

  // For the 'filling' scenario: start a fill 9 minutes before the end.
  // Before it, 6 hours of heavier use and no other fills, so the tank is low.
  const forcedFillAt = end === 'filling' ? endT - 6 * MIN : Infinity;
  const drainFrom = end === 'filling' ? endT - 6 * 60 * MIN : Infinity;

  while (t <= endT) {
    const h = istHour(t);
    const dayIdx = Math.floor((t / MIN + IST_OFFSET_MIN) / 1440);

    // Decide to start a fill.
    if (!filling) {
      const draining = t >= drainFrom;
      const morning = !draining && h >= 6.3 && h < 7.2 && morningFillDone !== dayIdx && level < 70 && rand() < 0.02;
      const low = !draining && level < 22 && rand() < 0.004;
      const forced = t >= forcedFillAt && t < forcedFillAt + STEP;
      if (morning || low || forced) {
        filling = true;
        curFill = { start: t, startPct: level };
        fillTarget = rand() < 0.75 ? 100 : 88 + Math.floor(rand() * 10);
        if (morning) morningFillDone = dayIdx;
      }
    }

    // Usage.
    if (burst <= 0 && rand() < (h >= 6 && h < 22 ? 0.0012 : 0.0002)) burst = (5 + rand() * 10) * MIN;
    let lpm = baseUseLpm(h) * (0.5 + rand());
    if (burst > 0) { lpm += 4; burst -= STEP; }
    if (t >= drainFrom && !filling) lpm += 1.5;
    const dayKey = new Date(t + IST_OFFSET_MIN * MIN).toISOString().slice(0, 10);
    const usedPct = Math.min(level, (lpm * STEP) / MIN / 10);
    truth.usedByDay[dayKey] = (truth.usedByDay[dayKey] || 0) + usedPct * 10;
    level -= (lpm * STEP) / MIN / 10; // 1 % = 10 L

    // Pump: ~50 L/min = 5 %/min, a bit slower as the tank fills.
    if (filling) {
      level += (5 - (level / 100) * 0.8) * (STEP / MIN);
      if (level >= fillTarget) {
        level = Math.min(level, 100); filling = false;
        truth.fills.push({ ...curFill, end: t, endPct: level }); curFill = null;
      }
    }
    level = Math.max(0, Math.min(100, level));

    // Sensor: distance with ~0.6 cm noise, then percent like the firmware.
    const trueCm = 114 - (level / 100) * 99;
    let cm = trueCm + (rand() - 0.5) * 1.2;
    if (rand() < 0.00004) cm = 118.8; // rare glitch reading
    const pct = Math.round(Math.max(0, Math.min(100, ((114 - cm) / 99) * 100)));

    uptime += 10;
    const online = !(t >= gapFrom && t < gapTo);
    if (online) {
      const due = lastUp === null || t - lastUp >= MIN;
      const early = lastUpPct !== null && Math.abs(pct - lastUpPct) >= 3 && t - lastUp >= 10_000;
      if (due || early) {
        out.push({
          created_at: new Date(t).toISOString(),
          percent: pct,
          distance_cm: Math.round(cm * 10) / 10,
          rssi: Math.round(-62 - rand() * 14 - (h > 12 && h < 16 ? 6 : 0)),
          uptime_s: uptime,
        });
        lastUp = t;
        lastUpPct = pct;
      }
    } else {
      uptime = 0; // pretend it rebooted
    }
    t += STEP;
  }
  if (curFill) truth.fills.push({ ...curFill, end: null, endPct: level });
  truth.outage = [gapFrom, gapTo];
  out.truth = truth;
  return out;
}
