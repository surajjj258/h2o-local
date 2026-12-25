// Writes the per-design icon SVGs (icons/a, icons/b, icons/c) and renders all
// PNG app icons with the installed Edge/Chrome.
//   cd tools && node make-icons.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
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
const f = (n) => n.toFixed(1);

// Each design: background (full bleed) + artwork in a 512 box. "any" icons get
// rounded corners; maskable icons are full bleed with the art scaled into the
// safe zone.
const DESIGNS = {
  a: {
    bg: `<rect width="512" height="512" fill="#05090b"/>
      <defs><pattern id="g" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#2de2d0" stroke-opacity=".09" stroke-width="2"/></pattern></defs>
      <rect width="512" height="512" fill="url(#g)"/>`,
    art: `<defs><clipPath id="d"><path d="${DROP}"/></clipPath></defs>
      <path d="M126 150H96V376H126M386 150H416V376H386" fill="none" stroke="#7e989c" stroke-width="14" stroke-linecap="square"/>
      <g clip-path="url(#d)">
        <rect x="120" y="262" width="272" height="160" fill="#2de2d0"/>
        <path d="${Array.from({ length: 9 }, (_, i) => `M120 ${274 + i * 16}h272`).join('')}" stroke="#05090b" stroke-opacity=".38" stroke-width="5"/>
      </g>
      <path d="${DROP}" fill="none" stroke="#2de2d0" stroke-width="16" stroke-linejoin="round"/>`,
  },
  b: {
    bg: `<defs><linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#1aa6ea"/><stop offset=".5" stop-color="#0a4f88"/><stop offset="1" stop-color="#021a33"/></linearGradient></defs>
      <rect width="512" height="512" fill="url(#bg)"/>`,
    art: `<defs>
        <clipPath id="d"><path d="${DROP}"/></clipPath>
        <linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9be8ff"/><stop offset="1" stop-color="#1784cf"/></linearGradient>
      </defs>
      <path d="${DROP}" fill="#fff" fill-opacity=".16"/>
      <g clip-path="url(#d)">
        <path d="M100 262c40-22 80-22 120 0s80 22 120 0 60-18 80-8V420H100Z" fill="#6fd8ff" fill-opacity=".6"/>
        <path d="M100 286c40 22 80 22 120 0s80-22 120 0 60 18 80 8V420H100Z" fill="url(#w)"/>
      </g>
      <path d="${DROP}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="10"/>
      <path d="M204 186c-22 30-36 58-38 86" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="16" stroke-linecap="round"/>`,
  },
  c: {
    bg: '<rect width="512" height="512" fill="#161616"/>',
    art: (() => {
      const C = 256, ang = (v) => ((135 + 2.7 * v) * Math.PI) / 180;
      const pt = (r, v) => [C + r * Math.cos(ang(v)), C + r * Math.sin(ang(v))];
      let ticks = '';
      for (let v = 0; v <= 100; v += 5) {
        const [x0, y0] = pt(v % 25 === 0 ? 150 : 158, v), [x1, y1] = pt(170, v);
        ticks += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${v <= 64 ? '#191919' : '#bdb8ae'}" stroke-width="${v % 25 === 0 ? 7 : 5}" stroke-linecap="round"/>`;
      }
      const arc = (v0, v1) => { const [a, b] = pt(128, v0), [c, d] = pt(128, v1); return `M${f(a)} ${f(b)}A128 128 0 ${2.7 * (v1 - v0) > 180 ? 1 : 0} 1 ${f(c)} ${f(d)}`; };
      const [px, py] = pt(128, 64), [qx, qy] = pt(96, 64), [rx, ry] = pt(176, 64);
      return `<defs><radialGradient id="face" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#fdfcfa"/><stop offset="1" stop-color="#e6e2da"/></radialGradient></defs>
        <circle cx="256" cy="256" r="196" fill="url(#face)"/>
        ${ticks}
        <path d="${arc(0, 100)}" fill="none" stroke="#191919" stroke-opacity=".12" stroke-width="9" stroke-linecap="round"/>
        <path d="${arc(0, 64)}" fill="none" stroke="#191919" stroke-width="9" stroke-linecap="round"/>
        <line x1="${f(qx)}" y1="${f(qy)}" x2="${f(rx)}" y2="${f(ry)}" stroke="#f2541b" stroke-width="12" stroke-linecap="round"/>
        <circle cx="${f(px)}" cy="${f(py)}" r="17" fill="#f2541b" stroke="#fdfcfa" stroke-width="7"/>`;
    })(),
  },
};

const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${inner}</svg>\n`;
for (const [d, { bg, art }] of Object.entries(DESIGNS)) {
  mkdirSync(ICONS + d, { recursive: true });
  writeFileSync(`${ICONS}${d}/icon.svg`, svg(`<defs><clipPath id="r"><rect width="512" height="512" rx="112"/></clipPath></defs><g clip-path="url(#r)">${bg}</g>${art}`));
  writeFileSync(`${ICONS}${d}/icon-maskable.svg`, svg(`${bg}<g transform="translate(51.2 51.2) scale(.8)">${art}</g>`));
}

const jobs = [];
for (const dir of ['', 'a/', 'b/', 'c/']) {
  jobs.push(
    { svg: `${dir}icon.svg`, out: `${dir}icon-192.png`, size: 192 },
    { svg: `${dir}icon.svg`, out: `${dir}icon-512.png`, size: 512 },
    { svg: `${dir}icon-maskable.svg`, out: `${dir}icon-maskable-512.png`, size: 512 },
    { svg: `${dir}icon-maskable.svg`, out: `${dir}apple-touch-icon.png`, size: 180 }, // iOS rounds the corners itself
  );
}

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
