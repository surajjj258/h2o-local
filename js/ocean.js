// The live tank: canvas water with layered sine waves, drifting light,
// bubbles and an inflow stream while filling, and a surface that tilts and
// sloshes with the phone's motion (when the phone allows it). The big % number
// is laid over the water twice: dark above the waterline, white below it, with
// the white copy clipped to the exact wave shape every frame.
import { reducedMotion } from './env.js';

const LAYERS = [ // back to front; len is the wavelength as a share of the width
  { amp: 6, len: 0.95, speed: 0.55, phase: 1.3, off: -9, fill: 'w1', alpha: 0.45 },
  { amp: 8, len: 1.4, speed: -0.75, phase: 4.1, off: -4, fill: 'w2', alpha: 0.6 },
  { amp: 5.5, len: 0.72, speed: 1.05, phase: 0.2, off: 0, fill: 'front', alpha: 1 },
];
const TOP = 0.08; // headroom kept above 100 % so the waves still show when full

export function createOceanGauge(container, root) {
  container.innerHTML = `<canvas class="ocean" aria-hidden="true"></canvas>
    <button class="tilt-btn" type="button" hidden aria-label="Let the water follow the phone's tilt">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5" transform="rotate(-14 12 12)"/><path d="M3 15c2.5-1.2 4.5-1.2 7 0s4.5 1.2 7 0 3-1 4-.5"/></svg>
      <span>Tilt</span>
    </button>`;
  const canvas = container.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const dry = root?.querySelector('.pct');
  let wet = null;
  if (dry) {
    wet = dry.cloneNode(true);
    wet.classList.add('pct-wet');
    wet.setAttribute('aria-hidden', 'true');
    dry.after(wet);
  }

  // ---- state ----
  let W = 0, H = 0, dpr = 1;
  let target = null;          // level we are heading to (null = no data)
  let level = 0;              // level being drawn (eases toward target)
  let speed = 1, speedTarget = 1;
  let energy = 1, energyTarget = 1;
  let tilt = 0, tiltVel = 0, tiltTarget = 0;
  let filling = false;
  let t = 0, last = 0, raf = 0, visible = true;
  let colors = null;
  const bubbles = [];
  let spawnAcc = 0;

  function readColors() {
    const s = getComputedStyle(container);
    const v = (n, d) => s.getPropertyValue(n).trim() || d;
    colors = { w1: v('--water-1', '#7fd3ff'), w2: v('--water-2', '#2a9be0'), w3: v('--water-3', '#0b5fa8'), deep: v('--water-deep', '#06386b') };
  }

  function resize() {
    const r = container.getBoundingClientRect();
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    draw();
  }

  const surfaceY = () => H - (level / 100) * H * (1 - TOP) - (level <= 0.5 ? -2 : 0);

  function waveY(L, x, base) {
    const k = (2 * Math.PI) / (L.len * W);
    const a = L.amp * energy;
    return base + L.off + Math.tan(tilt) * (x - W / 2)
      + a * (0.72 * Math.sin(k * x + t * L.speed * 2 + L.phase)
           + 0.28 * Math.sin(k * 2.3 * x - t * L.speed * 3.1 + L.phase * 2));
  }

  function wavePath(L, base) {
    ctx.beginPath();
    const step = Math.max(4, W / 70);
    ctx.moveTo(0, waveY(L, 0, base));
    for (let x = step; x < W + step; x += step) ctx.lineTo(Math.min(x, W), waveY(L, Math.min(x, W), base));
    ctx.lineTo(W, H + 2); ctx.lineTo(0, H + 2); ctx.closePath();
  }

  function draw() {
    if (!W || !colors) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (target == null) { clipWet(null); return; }
    const base = surfaceY();
    const front = LAYERS[LAYERS.length - 1];

    for (const L of LAYERS) {
      wavePath(L, base);
      if (L.fill === 'front') {
        const g = ctx.createLinearGradient(0, base - 10, 0, H);
        g.addColorStop(0, colors.w1);
        g.addColorStop(0.18, colors.w2);
        g.addColorStop(0.6, colors.w3);
        g.addColorStop(1, colors.deep);
        ctx.fillStyle = g;
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = colors[L.fill];
        ctx.globalAlpha = L.alpha;
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Light drifting through the water.
    ctx.save();
    wavePath(front, base);
    ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const cx = ((i * 0.31 + t * 0.018 * (i % 2 ? 1 : -1)) % 1 + 1) % 1 * W;
      const cy = base + (H - base) * (0.25 + 0.18 * i) + Math.sin(t * 0.4 + i) * 8;
      const r = Math.max(W, H) * (0.22 + 0.05 * i);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.10)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalCompositeOperation = 'source-over';

    // Bubbles (only below the surface).
    for (const b of bubbles) {
      ctx.beginPath();
      ctx.arc(b.x + Math.sin(b.y * 0.05 + b.p) * 3, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${b.a})`;
      ctx.fill();
    }
    ctx.restore();

    // Inflow stream and ripples while filling.
    if (filling) {
      const sx = W * 0.5, sy = waveY(front, sx, base);
      const g = ctx.createLinearGradient(0, 0, 0, sy);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.3, 'rgba(210,240,255,0.65)');
      g.addColorStop(1, 'rgba(210,240,255,0.85)');
      ctx.fillStyle = g;
      ctx.beginPath();
      const wob = Math.sin(t * 9) * 0.8;
      ctx.moveTo(sx - 4 + wob, 0); ctx.lineTo(sx + 4 + wob, 0);
      ctx.lineTo(sx + 3 - wob, sy); ctx.lineTo(sx - 3 - wob, sy); ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        const p = ((t * 0.9 + i / 3) % 1);
        ctx.beginPath();
        ctx.ellipse(sx, sy + 2, 6 + p * 46, 2 + p * 7, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - p)})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Bright line along the surface.
    ctx.beginPath();
    const step = Math.max(4, W / 70);
    for (let x = 0; x <= W + step; x += step) {
      const xx = Math.min(x, W), y = waveY(front, xx, base);
      if (x === 0) ctx.moveTo(xx, y); else ctx.lineTo(xx, y);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    clipWet(base);
  }

  /** Clip the white copy of the number to the area under the front wave. */
  function clipWet(base) {
    if (!wet) return;
    if (base == null) { wet.style.clipPath = 'inset(100% 0 0 0)'; return; }
    const cr = canvas.getBoundingClientRect();
    const wr = wet.getBoundingClientRect();
    if (!wr.width) return;
    const front = LAYERS[LAYERS.length - 1];
    const ox = wr.left - cr.left, oy = wr.top - cr.top;
    const N = 28, pts = [];
    for (let i = 0; i <= N; i++) {
      const x = ox + (wr.width * i) / N;
      pts.push(`${((i / N) * 100).toFixed(2)}% ${(waveY(front, x, base) - oy).toFixed(1)}px`);
    }
    wet.style.clipPath = `polygon(${pts.join(',')}, 100% 300%, 0 300%)`;
  }

  function stepSim(dt) {
    t += dt * speed;
    // Ease toward the target level (about 1.5 s to settle).
    if (target != null) level += (target - level) * (1 - Math.exp(-dt * 2.4));
    speed += (speedTarget - speed) * (1 - Math.exp(-dt * 1.5));
    energyTarget = filling ? 1.6 : 1;
    // Spring for the tilt: a little slosh after the phone moves.
    const acc = 26 * (tiltTarget - tilt) - 3.2 * tiltVel;
    tiltVel += acc * dt; tilt += tiltVel * dt;
    energy += (energyTarget + Math.min(1.4, Math.abs(tiltVel) * 2.2) - energy) * (1 - Math.exp(-dt * 2));

    // Bubbles: lots while filling, a few drifting particles otherwise.
    if (target != null) {
      spawnAcc += dt * (filling ? 16 : 0.7);
      while (spawnAcc > 1) {
        spawnAcc -= 1;
        bubbles.push({ x: filling ? W * 0.5 + (Math.random() - 0.5) * W * 0.5 : Math.random() * W, y: H + 4,
          r: filling ? 1.2 + Math.random() * 2.8 : 0.8 + Math.random() * 1.4, v: 28 + Math.random() * 46,
          p: Math.random() * 6, a: filling ? 0.35 + Math.random() * 0.3 : 0.18 + Math.random() * 0.15 });
      }
    }
    const base = surfaceY();
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.y -= b.v * dt;
      if (b.y < base + 6 || bubbles.length > 140) bubbles.splice(i, 1);
    }
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    stepSim(dt);
    draw();
    if (running()) raf = requestAnimationFrame(frame);
  }

  const running = () => visible && document.visibilityState === 'visible' && !reducedMotion();
  function start() {
    if (!raf && running()) { last = 0; raf = requestAnimationFrame(frame); }
    else if (!running()) { if (target != null) level = target; draw(); }
  }

  // ---- tilt ----
  const btn = container.querySelector('.tilt-btn');
  let gotMotion = false;
  function onOrient(e) {
    if (e.gamma == null) return;
    gotMotion = true;
    btn.hidden = true; // motion is arriving, so permission is not needed (or already given)
    const angle = screen.orientation ? screen.orientation.angle : Number(window.orientation) || 0;
    const g = angle === 90 ? e.beta : angle === 270 || angle === -90 ? -e.beta : e.gamma;
    const deg = Math.max(-22, Math.min(22, g));
    tiltTarget = (-deg * Math.PI) / 180;
    container.dataset.tilt = String(Math.round(deg)); // for tests
  }
  if (typeof DeviceOrientationEvent !== 'undefined' && window.isSecureContext && !reducedMotion()) {
    // Listen straight away: Android and desktop deliver events without asking,
    // and on iPhone they also arrive if permission was granted earlier.
    addEventListener('deviceorientation', onOrient);
    if (typeof DeviceOrientationEvent.requestPermission === 'function' && matchMedia('(pointer: coarse)').matches) {
      // iPhone/iPad: motion needs a tap on a button to ask for permission. Only
      // offer it if no motion has arrived by itself (it does on Android, and on
      // iPhone when permission was already given earlier).
      setTimeout(() => { if (!gotMotion) btn.hidden = false; }, 1000);
      btn.addEventListener('click', async () => {
        try {
          const res = await DeviceOrientationEvent.requestPermission();
          btn.hidden = true;
          container.dataset.tiltPermission = res;
        } catch {
          btn.hidden = true;
        }
      });
    }
  }

  // ---- lifecycle ----
  readColors();
  new ResizeObserver(resize).observe(container);
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; start(); }).observe(container);
  document.addEventListener('visibilitychange', start);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); draw(); });
  if (document.fonts) document.fonts.ready.then(() => draw());

  return {
    set({ pct, filling: f = false, stale = false }) {
      target = pct == null ? null : Math.max(0, Math.min(100, pct));
      if (target == null) level = 0;
      filling = f && !stale;
      speedTarget = stale ? 0.18 : filling ? 2.6 : 1;
      container.classList.toggle('is-stale', stale);
      container.classList.toggle('is-filling', filling);
      container.classList.toggle('is-empty', pct == null);
      start();
    },
  };
}
