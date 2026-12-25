// Writes the app icon SVGs (icons/icon.svg, icons/icon-maskable.svg) and
// renders the PNG app icons with the installed Edge/Chrome.
//   cd tools && node make-icons.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ICONS = fileURLToPath(new URL('../icons/', import.meta.url));
const executablePath = process.env.BROWSER || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));

const DROP = 'M256 92c62 74 112 134 112 192a112 112 0 0 1-224 0c0-58 50-118 112-192Z';
// Background (full bleed) + artwork in a 512 box: a glossy drop with two layers
// of water on a deep-sea gradient. The "any" icon gets rounded corners; the
// maskable icon is full bleed with the art scaled into the safe zone.
const BG = `<defs><linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#1aa6ea"/><stop offset=".5" stop-color="#0a4f88"/><stop offset="1" stop-color="#021a33"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#bg)"/>`;
const ART = `<defs>
    <clipPath id="d"><path d="${DROP}"/></clipPath>
    <linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9be8ff"/><stop offset="1" stop-color="#1784cf"/></linearGradient>
  </defs>
  <path d="${DROP}" fill="#fff" fill-opacity=".16"/>
  <g clip-path="url(#d)">
    <path d="M100 262c40-22 80-22 120 0s80 22 120 0 60-18 80-8V420H100Z" fill="#6fd8ff" fill-opacity=".6"/>
    <path d="M100 286c40 22 80 22 120 0s80-22 120 0 60 18 80 8V420H100Z" fill="url(#w)"/>
  </g>
  <path d="${DROP}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="10"/>
  <path d="M204 186c-22 30-36 58-38 86" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="16" stroke-linecap="round"/>`;

const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${inner}</svg>\n`;
writeFileSync(`${ICONS}icon.svg`, svg(`<defs><clipPath id="r"><rect width="512" height="512" rx="112"/></clipPath></defs><g clip-path="url(#r)">${BG}</g>${ART}`));
writeFileSync(`${ICONS}icon-maskable.svg`, svg(`${BG}<g transform="translate(51.2 51.2) scale(.8)">${ART}</g>`));

const jobs = [
  { svg: 'icon.svg', out: 'icon-192.png', size: 192 },
  { svg: 'icon.svg', out: 'icon-512.png', size: 512 },
  { svg: 'icon-maskable.svg', out: 'icon-maskable-512.png', size: 512 },
  { svg: 'icon-maskable.svg', out: 'apple-touch-icon.png', size: 180 }, // iOS rounds the corners itself
];

const browser = await puppeteer.launch({ executablePath, headless: true });
const page = await browser.newPage();
for (const j of jobs) {
  const src = readFileSync(ICONS + j.svg, 'utf8');
  await page.setViewport({ width: j.size, height: j.size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}" width="${j.size}" height="${j.size}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.querySelector('img').complete);
  await page.screenshot({ path: ICONS + j.out, omitBackground: true, clip: { x: 0, y: 0, width: j.size, height: j.size } });
  console.log(`icons/${j.out}  ${j.size}x${j.size}`);
}
await browser.close();
