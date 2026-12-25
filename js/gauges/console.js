// Design A ("Homelab console"): a segmented level bar, 20 cells of 5 %, with
// LOW / HIGH markers. Cells light up one after another when the level changes;
// the next cell blinks while the tank is filling.
import { CONFIG } from '../../config.js';

const CELLS = 20;

export function createConsoleGauge(container) {
  const { lowPct, almostFullPct } = CONFIG.thresholds;
  container.innerHTML = `
    <div class="sg" role="img" aria-label="Tank level bar">
      <div class="sg-cells">${Array.from({ length: CELLS }, (_, i) => `<i style="--i:${i}"></i>`).join('')}
        <b class="sg-mark" style="left:${lowPct}%"></b><b class="sg-mark" style="left:${almostFullPct}%"></b>
      </div>
      <div class="sg-scale">
        <span style="left:0">0</span>
        <span style="left:${lowPct}%">${lowPct} low</span>
        <span style="left:${almostFullPct}%">${almostFullPct} high</span>
        <span style="left:100%">100</span>
      </div>
    </div>`;
  const root = container.querySelector('.sg');
  const cells = [...root.querySelectorAll('.sg-cells i')];
  let lit = 0;

  return {
    set({ pct, filling = false, stale = false, status = 'none' }) {
      const n = pct == null ? 0 : Math.max(0, Math.min(CELLS, Math.round(pct / (100 / CELLS))));
      // Stagger each changed cell so the bar "counts" up or down.
      cells.forEach((c, i) => {
        const changed = (i < n) !== (i < lit);
        const order = n > lit ? i - lit : lit - 1 - i;
        c.style.setProperty('--d', changed ? `${Math.max(0, order) * 35}ms` : '0ms');
        c.classList.toggle('on', i < n);
        c.classList.toggle('next', i === n);
      });
      lit = n;
      root.dataset.status = status;
      root.classList.toggle('is-filling', filling && !stale);
      root.classList.toggle('is-stale', stale);
      root.classList.toggle('is-empty', pct == null);
      root.setAttribute('aria-label', pct == null ? 'Tank level bar, no data' : `Tank level bar, ${pct} percent`);
    },
  };
}
