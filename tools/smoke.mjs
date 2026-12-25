// Smoke test: open every screen in every mock scenario on a phone-sized
// headless browser, fail on any console error, save screenshots.
//
//   cd tools && node smoke.mjs [--only normal:live] [--out DIR] [--url https://...]
//
// Uses the installed Microsoft Edge or Chrome (puppeteer-core, no download).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const OUT = arg('--out', fileURLToPath(new URL('./.screens/', import.meta.url)));
const ONLY = arg('--only', null);
const REMOTE = arg('--url', null);
const DESIGNS = arg('--designs', 'classic').split(',');
mkdirSync(OUT, { recursive: true });

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const executablePath = process.env.BROWSER || BROWSERS.find((p) => existsSync(p));
if (!executablePath) { console.error('No Edge/Chrome found; set BROWSER=path'); process.exit(2); }

const PORT = 8091;
let server = null;
if (!REMOTE) {
  server = spawn(process.execPath, [fileURLToPath(new URL('./devserver.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(PORT), HTTPS: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((ok, fail) => {
    server.stdout.on('data', (d) => { if (String(d).includes('dev server')) ok(); });
    server.on('exit', () => fail(new Error('dev server exited')));
  });
}

const SCENARIOS = REMOTE ? ['real'] : ['normal', 'filling', 'stale', 'empty', 'down', 'nosql'];
const TABS = ['live', 'history', 'usage', 'fills'];
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-first-run'] });
let failures = 0;

try {
  for (const design of DESIGNS) for (const scheme of ['light', 'dark']) {
    for (const sc of SCENARIOS) {
      for (const tab of TABS) {
        if (ONLY && ONLY !== `${sc}:${tab}` && ONLY !== sc && ONLY !== tab) continue;
        if (scheme === 'dark' && !['normal', 'filling', 'stale'].includes(sc)) continue;
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
        const errors = [];
        page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(503|404)/.test(m.text())) errors.push(`console: ${m.text()}`); });
        page.on('requestfailed', (r) => { if (!r.url().includes('/mock/')) errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
        const url = REMOTE ? `${REMOTE.replace(/\/$/, '')}/?design=${design}#${tab}` : `http://localhost:${PORT}/?design=${design}&api=/mock/${sc}#${tab}`;
        await page.goto(url, { waitUntil: 'networkidle0', timeout: 30_000 });
        await new Promise((r) => setTimeout(r, 2600)); // splash, number count-up, chart draw-in
        const file = join(OUT, `${design}-${sc}-${tab}-${scheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        const check = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          design: document.documentElement.dataset.design,
          splash: !!document.getElementById('splash'),
        }));
        if (check.overflow) errors.push('horizontal overflow');
        if (check.design !== design) errors.push(`design is ${check.design}, expected ${design}`);
        if (check.splash) errors.push('splash still showing');
        console.log(`${errors.length ? 'FAIL' : 'ok  '}  ${design.padEnd(8)} ${sc.padEnd(8)} ${tab.padEnd(8)} ${scheme}${errors.length ? '\n      ' + errors.join('\n      ') : ''}`);
        if (errors.length) failures++;
        await ctx.close();
      }
    }
  }

  // Offline: the service worker must serve the app shell and the last data.
  if (!REMOTE && (!ONLY || ONLY === 'offline')) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    const url = `http://localhost:${PORT}/?api=/mock/normal#live`;
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: 'networkidle0' }); // now controlled by the SW; data gets cached
    await new Promise((r) => setTimeout(r, 1000));
    // Take the server away entirely (CDP offline mode does not apply to the
    // service worker's own fetches, so it would not prove anything).
    server.kill();
    await new Promise((r) => setTimeout(r, 500));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await new Promise((r) => setTimeout(r, 2500));
    const r = await page.evaluate(() => ({
      pct: document.querySelector('.pct-num')?.textContent,
      banner: document.querySelector('#banner')?.innerText || '',
      hidden: document.querySelector('#banner')?.hidden,
    }));
    await page.screenshot({ path: join(OUT, 'offline-live-light.png'), fullPage: true });
    if (!r.pct || r.pct === '--') errors.push(`no cached level shown (${r.pct})`);
    if (r.hidden || !/saved/i.test(r.banner)) errors.push(`banner does not say data is saved (${r.banner})`);
    console.log(`${errors.length ? 'FAIL' : 'ok  '}  offline  live     light  level ${r.pct}%, banner "${r.banner.replace(/\s+/g, ' ').trim()}"${errors.length ? '\n      ' + errors.join('\n      ') : ''}`);
    if (errors.length) failures++;
    await ctx.close();
  }
} finally {
  await browser.close();
  server?.kill();
}
console.log(failures ? `${failures} screen(s) with problems` : `all screens ok, screenshots in ${OUT}`);
process.exit(failures ? 1 : 0);
