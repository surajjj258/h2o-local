// Local dev server for H2O.local.
//
//   cd tools && npm install && npm run dev        ->  http://localhost:8080
//
// Serves the app from the repo root, plus a mock Supabase REST API backed by
// PGlite (real Postgres in WASM) running the repo's supabase/0*.sql files on
// synthetic data. Open the app with ?api=/mock/<scenario> to use it:
//
//   http://localhost:8080/?api=/mock/normal    30 days of realistic data, live now
//   http://localhost:8080/?api=/mock/filling   pump running right now
//   http://localhost:8080/?api=/mock/stale     sensor offline for 3 hours
//   http://localhost:8080/?api=/mock/empty     empty table
//   http://localhost:8080/?api=/mock/down      database unreachable (HTTP 503)
//   http://localhost:8080/?api=/mock/nosql     functions not installed (HTTP 404)
//
// Without ?api the app talks to the real Supabase project from config.js.

import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { synthReadings } from './synth.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.sql': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);

const SCHEMA = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;
  grant usage on schema public to anon, authenticated;
  create table public.readings (
    id bigint generated always as identity primary key,
    created_at timestamptz not null default now(),
    percent smallint not null check (percent between 0 and 100),
    distance_cm real not null, rssi smallint, uptime_s bigint);
  create index on public.readings (created_at desc);
  alter table public.readings enable row level security;
  create policy anon_read on public.readings for select to anon using (true);
  grant select on public.readings to anon, authenticated;
`;

function sqlFiles() {
  const dir = join(ROOT, 'supabase');
  return readdirSync(dir).filter((f) => /^0\d\d_.*\.sql$/.test(f)).sort().map((f) => join(dir, f));
}

async function makeDb(rows, withSql = true) {
  const db = new PGlite();
  await db.exec(SCHEMA);
  if (withSql) for (const f of sqlFiles()) await db.exec(readFileSync(f, 'utf8'));
  for (let i = 0; i < rows.length; i += 5000) {
    const chunk = rows.slice(i, i + 5000);
    await db.query(
      `insert into public.readings (created_at, percent, distance_cm, rssi, uptime_s)
       select * from unnest($1::timestamptz[], $2::smallint[], $3::real[], $4::smallint[], $5::bigint[])`,
      [chunk.map((r) => r.created_at), chunk.map((r) => r.percent), chunk.map((r) => r.distance_cm),
       chunk.map((r) => r.rssi), chunk.map((r) => r.uptime_s)]);
  }
  return db;
}

console.log('Building mock databases...');
const t0 = Date.now();
const normalRows = synthReadings({ end: 'normal' });
const dbs = {
  normal: await makeDb(normalRows),
  filling: await makeDb(synthReadings({ end: 'filling', seed: 11 })),
  stale: await makeDb(synthReadings({ endAgoMin: 180, seed: 5 })),
  empty: await makeDb([]),
  nosql: await makeDb(normalRows.slice(-100), false),
};
console.log(`  ${normalRows.length} synthetic rows per scenario, ready in ${Date.now() - t0} ms`);

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function toJsonRows(result) {
  const types = Object.fromEntries(result.fields.map((f) => [f.name, f.dataTypeID]));
  return result.rows.map((row) => {
    const o = {};
    for (const [k, v] of Object.entries(row)) {
      if (v instanceof Date && types[k] === 1082) o[k] = v.toISOString().slice(0, 10); // date
      else if (typeof v === 'string' && types[k] === 1700) o[k] = Number(v);          // numeric
      else o[k] = v;
    }
    return o;
  });
}

async function mockRpc(req, res, scenario, fn, params) {
  if (scenario === 'down') return json(res, 503, { message: 'Service Unavailable (mock)' });
  const db = dbs[scenario];
  if (!db) return json(res, 404, { message: `unknown scenario ${scenario}` });
  if (!/^[a-z_]+$/.test(fn)) return json(res, 400, { message: 'bad function name' });
  const args = [];
  for (const [k, v] of params) {
    if (!/^p_[a-z_]+$/.test(k)) return json(res, 400, { message: `bad arg ${k}` });
    args.push(`${k} => '${String(v).replace(/'/g, "''")}'`);
  }
  try {
    await db.exec('set role anon');
    const r = await db.query(`select * from public.${fn}(${args.join(', ')})`);
    await new Promise((ok) => setTimeout(ok, 120)); // feel a little like a network
    json(res, 200, toJsonRows(r));
  } catch (e) {
    if (/does not exist/.test(e.message)) {
      return json(res, 404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
    }
    json(res, 400, { code: e.code, message: e.message });
  } finally {
    await db.exec('reset role');
  }
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const m = url.pathname.match(/^\/mock\/([a-z]+)\/rest\/v1\/rpc\/([a-z_]+)$/);
  if (m) return mockRpc(req, res, m[1], m[2], url.searchParams);

  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = resolve(join(ROOT, p));
  if (!file.startsWith(ROOT + sep) || file.includes(`${sep}tools${sep}`) || file.includes(`${sep}.`)) {
    res.writeHead(403); return res.end('forbidden');
  }
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(readFileSync(file));
}

/** Self-signed certificate for https on the local network (phone tilt sensors need https). */
async function devCert(ips) {
  const dir = fileURLToPath(new URL('./.cert/', import.meta.url));
  const keyFile = join(dir, 'key.pem'), certFile = join(dir, 'cert.pem'), ipFile = join(dir, 'ips.txt');
  const want = ips.join(',');
  if (existsSync(certFile) && existsSync(ipFile) && readFileSync(ipFile, 'utf8') === want) {
    return { key: readFileSync(keyFile), cert: readFileSync(certFile) };
  }
  const { generate } = await import('selfsigned');
  const pems = await generate([{ name: 'commonName', value: 'h2o.local dev' }], {
    days: 365, keySize: 2048,
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips.map((ip) => ({ type: 7, ip }))] }],
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(keyFile, pems.private); writeFileSync(certFile, pems.cert); writeFileSync(ipFile, want);
  return { key: pems.private, cert: pems.cert };
}

const lanIps = Object.values(os.networkInterfaces()).flat()
  .filter((n) => n && n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254')).map((n) => n.address);

http.createServer(handle).listen(PORT, () => {
  console.log(`H2O.local dev server: http://localhost:${PORT}/?api=/mock/normal`);
  console.log('  scenarios: normal, filling, stale, empty, down, nosql   (no ?api = real Supabase)');
  for (const ip of lanIps) console.log(`  on your network:  http://${ip}:${PORT}/?design=a&api=/mock/normal`);
});

if (process.env.HTTPS !== '0') {
  try {
    const creds = await devCert(['127.0.0.1', ...lanIps]);
    https.createServer(creds, handle).listen(HTTPS_PORT, () => {
      for (const ip of lanIps) console.log(`  https (tilt):     https://${ip}:${HTTPS_PORT}/?design=b&api=/mock/filling  (accept the certificate warning)`);
    });
  } catch (e) {
    console.log(`  (https not started: ${e.message})`);
  }
}
