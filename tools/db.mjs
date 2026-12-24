// Apply the supabase/*.sql files to the real Supabase database and check them.
//
//   cd tools
//   node db.mjs apply      run supabase/0*.sql in order (each in a transaction)
//   node db.mjs check      call every function through the public REST API
//                          with the publishable key, exactly like the app does
//   node db.mjs sql "select count(*) from readings"
//
// Needs the database password in the repo-root .env file (gitignored):
//   SUPABASE_DB_PASSWORD=...
// or a full connection string (Supabase dashboard > Connect > Session pooler):
//   DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-...pooler.supabase.com:5432/postgres
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { CONFIG } = await import(new URL('../config.js', import.meta.url));
const REF = new URL(CONFIG.supabaseUrl).hostname.split('.')[0];

function env() {
  const out = { ...process.env };
  const file = join(ROOT, '.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

async function connect() {
  const e = env();
  const candidates = e.DATABASE_URL
    ? [e.DATABASE_URL]
    : e.SUPABASE_DB_PASSWORD
      ? ['aws-0', 'aws-1'].map((p) =>
          `postgresql://postgres.${REF}:${encodeURIComponent(e.SUPABASE_DB_PASSWORD)}@${p}-ap-south-1.pooler.supabase.com:5432/postgres`)
      : [];
  if (!candidates.length) {
    console.error('Missing SUPABASE_DB_PASSWORD (or DATABASE_URL) in .env at the repo root.');
    process.exit(2);
  }
  let lastErr;
  for (const url of candidates) {
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10_000 });
    try {
      await client.connect();
      console.log(`connected via ${new URL(url).hostname}`);
      return client;
    } catch (err) {
      lastErr = err;
      await client.end().catch(() => {});
    }
  }
  console.error(`Could not connect: ${lastErr?.message}`);
  process.exit(1);
}

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === 'apply') {
  const db = await connect();
  const dir = join(ROOT, 'supabase');
  const files = readdirSync(dir).filter((f) => /^0\d\d_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    try {
      await db.query('begin');
      await db.query(readFileSync(join(dir, f), 'utf8'));
      await db.query('commit');
      console.log(`applied  ${f}`);
    } catch (err) {
      await db.query('rollback').catch(() => {});
      console.error(`FAILED   ${f}: ${err.message}`);
      await db.end();
      process.exit(1);
    }
  }
  await db.end();
} else if (cmd === 'sql') {
  const db = await connect();
  const r = await db.query(rest.join(' '));
  console.table(r.rows);
  await db.end();
} else if (cmd === 'check') {
  const calls = [
    ['live_status', { p_window_min: CONFIG.filling.windowMin, p_min_rise: CONFIG.filling.minRisePct }],
    ['level_series', { p_hours: 24 }],
    ['level_series', { p_hours: 168 }],
    ['level_series', { p_hours: 720 }],
    ['daily_usage', { p_days: 30, p_noise_pct: CONFIG.usage.noiseDropPct, p_tz: CONFIG.timeZone }],
    ['fill_events', { p_days: 30, p_min_rise: CONFIG.fills.minRisePct }],
  ];
  let bad = 0;
  for (const [fn, params] of calls) {
    const t = Date.now();
    const res = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${fn}?${new URLSearchParams(params)}`, {
      headers: { apikey: CONFIG.supabaseKey, Accept: 'application/json' },
    });
    const body = await res.json().catch(() => null);
    const ok = res.ok && Array.isArray(body);
    if (!ok) bad++;
    const sample = ok && body.length ? JSON.stringify(body[body.length - 1]).slice(0, 140) : JSON.stringify(body).slice(0, 200);
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${fn}(${Object.values(params).join(',')})  HTTP ${res.status}  ${ok ? body.length + ' rows' : ''}  ${Date.now() - t} ms\n      ${sample}`);
  }
  process.exit(bad ? 1 : 0);
} else {
  console.log('usage: node db.mjs apply | check | sql "<query>"');
}
