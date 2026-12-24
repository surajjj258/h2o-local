// Animated SVG water tank. The water level eases between values; waves drift;
// bubbles and an inflow stream show while filling. Respects reduced motion (CSS).

const W = 160;   // inner tank width
const H = 210;   // inner tank height
const X0 = 20;
const Y0 = 30;

function wavePath(amp, len) {
  // Two tank-widths of a sine-ish wave so it can scroll seamlessly.
  let d = `M ${X0 - W} ${Y0}`;
  for (let x = -W; x < W * 2; x += len) {
    d += ` q ${len / 4} ${-amp} ${len / 2} 0 t ${len / 2} 0`;
  }
  d += ` V ${Y0 + H + 40} H ${X0 - W} Z`;
  return d;
}

export function createTank(container) {
  container.innerHTML = `
  <svg class="tank" viewBox="0 0 200 260" role="img" aria-label="Water tank">
    <defs>
      <clipPath id="tank-clip"><rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="26"/></clipPath>
      <linearGradient id="water-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class="water-top"/>
        <stop offset="1" class="water-bottom"/>
      </linearGradient>
      <linearGradient id="glass-grad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity=".0"/>
        <stop offset=".12" stop-color="#fff" stop-opacity=".22"/>
        <stop offset=".22" stop-color="#fff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect class="tank-lid" x="78" y="14" width="44" height="12" rx="4"/>
    <g class="tank-stream"><rect x="96" y="0" width="8" height="${Y0 + 8}" rx="4"/></g>
    <rect class="tank-body" x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="26"/>
    <g clip-path="url(#tank-clip)">
      <g class="tank-water">
        <path class="wave wave-back" d="${wavePath(5, 80)}"/>
        <path class="wave wave-front" d="${wavePath(6, 100)}" fill="url(#water-grad)"/>
        <g class="bubbles">
          <circle cx="60" cy="${Y0 + H}" r="3"/><circle cx="96" cy="${Y0 + H}" r="2.2"/>
          <circle cx="128" cy="${Y0 + H}" r="2.8"/><circle cx="148" cy="${Y0 + H}" r="1.8"/>
        </g>
      </g>
      <g class="tank-ticks">
        ${[25, 50, 75].map((p) => `<line x1="${X0}" x2="${X0 + 12}" y1="${Y0 + H * (1 - p / 100)}" y2="${Y0 + H * (1 - p / 100)}"/>`).join('')}
      </g>
    </g>
    <rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="26" fill="url(#glass-grad)" pointer-events="none"/>
    <rect class="tank-outline" x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="26"/>
  </svg>`;

  const svg = container.querySelector('svg');
  const water = svg.querySelector('.tank-water');

  return {
    /** @param {{pct:number|null, filling?:boolean, stale?:boolean}} s */
    set({ pct, filling = false, stale = false }) {
      const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
      // Keep a sliver of water visible at 0 % so the tank never looks broken.
      const y = Math.min(H - 3, H * (1 - p / 100));
      water.style.transform = `translateY(${y}px)`;
      svg.classList.toggle('is-filling', filling && !stale);
      svg.classList.toggle('is-stale', stale);
      svg.classList.toggle('is-empty', pct == null);
      svg.setAttribute('aria-label', pct == null ? 'Water tank, no data' : `Water tank ${Math.round(p)} percent full`);
    },
  };
}
