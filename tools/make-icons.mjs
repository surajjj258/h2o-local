// Renders the PNG app icons from icons/*.svg with the installed Edge/Chrome.
//   cd tools && node make-icons.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ICONS = fileURLToPath(new URL('../icons/', import.meta.url));
const executablePath = process.env.BROWSER || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));

const jobs = [
  { svg: 'icon.svg', out: 'icon-192.png', size: 192 },
  { svg: 'icon.svg', out: 'icon-512.png', size: 512 },
  { svg: 'icon-maskable.svg', out: 'icon-maskable-512.png', size: 512 },
  { svg: 'icon-maskable.svg', out: 'apple-touch-icon.png', size: 180 }, // iOS rounds the corners itself
];

const browser = await puppeteer.launch({ executablePath, headless: true });
const page = await browser.newPage();
for (const j of jobs) {
  const svg = readFileSync(ICONS + j.svg, 'utf8');
  await page.setViewport({ width: j.size, height: j.size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${j.size}" height="${j.size}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.querySelector('img').complete);
  await page.screenshot({ path: ICONS + j.out, omitBackground: true, clip: { x: 0, y: 0, width: j.size, height: j.size } });
  console.log(`icons/${j.out}  ${j.size}x${j.size}`);
}
await browser.close();
