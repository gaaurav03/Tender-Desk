#!/usr/bin/env node
// Browser tests (T-02, U-02): starts the sample portal, the API and a production build of the dashboard against
// their own database, fills it with the demo data, runs Playwright at desktop and 375 px widths, and stops it all.
//
//   npm run e2e                 build the dashboard, then test
//   E2E_BUILD=0 npm run e2e     reuse the last build (apps/web/.next-e2e)
//   npm run e2e -- --grep guest pass anything after -- to Playwright
//
// The database is reset each run and must be named *_e2e, so the demo and test databases are never touched. The
// worker is not started: the tests call the API the way the dashboard does, and nothing runs behind their back.
// Screenshot runs (SHOTS=1) are the exception: they start it, so the pictures show the app as it runs.
// Needs the ports of `npm run dev` (3000, 4100, 4300) free.
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://tender:tender@localhost:5433/tender_finder_e2e';
const children = [];
const env = {
  ...process.env,
  DATABASE_URL: DB,
  NODE_ENV: 'development', // the API's person picker signs the tests in; production refuses it (S-03)
  FAKE_PORTAL_STATE: 'db',
  FILE_STORE: 'db',
  GUEST_ACCESS: 'true',
  WEB_URL: 'http://localhost:3000',
  NEXT_DIST_DIR: '.next-e2e',
  NEXT_TELEMETRY_DISABLED: '1',
};

function busy(port) {
  return new Promise((done) => {
    const s = net.connect(port, '127.0.0.1');
    s.on('connect', () => (s.destroy(), done(true)));
    s.on('error', () => done(false));
  });
}

async function resetDatabase() {
  const url = new URL(DB);
  const name = url.pathname.slice(1);
  if (!/^[a-z_][a-z0-9_]*_e2e$/.test(name)) throw new Error(`Refusing to reset "${name}": the name must end in _e2e`);
  const admin = new URL(DB);
  admin.pathname = '/postgres';
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  if (!(await c.query('select 1 from pg_database where datname = $1', [name])).rowCount)
    await c.query(`create database ${name}`);
  await c.end();
  execFileSync(process.execPath, ['packages/db/dist/migrate.js', '--reset'], { env, stdio: 'inherit' });
}

function start(name, args, opts = {}) {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  const lines = [];
  // Each server's output goes to var/e2e-<name>.log, for a failure that shows only in the browser.
  mkdirSync('var', { recursive: true });
  const file = createWriteStream(`var/e2e-${name}.log`);
  const keep = (d) => {
    file.write(d);
    lines.push(String(d));
    if (lines.length > 200) lines.shift();
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('exit', (code) => {
    if (!stopping && code) console.error(`[e2e] ${name} stopped (${code}):\n${lines.join('').slice(-3000)}`);
  });
  children.push(child);
}

async function waitFor(url, label) {
  for (let i = 0; i < 180; i++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(5000) })).status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${label} did not start at ${url}`);
}

let stopping = false;
function stopAll() {
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill();
}
process.on('SIGINT', () => (stopAll(), process.exit(130)));

let code = 1;
try {
  for (const port of [3000, 4100, 4300])
    if (await busy(port)) throw new Error(`Port ${port} is in use. Stop \`npm run dev\` first.`);
  await resetDatabase();
  if (process.env.E2E_BUILD !== '0') {
    console.log('[e2e] Building the dashboard');
    execFileSync(process.execPath, ['../../node_modules/next/dist/bin/next', 'build'], {
      cwd: 'apps/web',
      env: { ...env, NODE_ENV: 'production' },
      stdio: 'inherit',
    });
  }
  start('portal', ['apps/fake-gem/dist/main.js']);
  await waitFor('http://localhost:4100/', 'sample portal');
  start('api', ['apps/api/dist/main.js']);
  await waitFor('http://localhost:4300/auth/options', 'API');
  start('web', ['../../node_modules/next/dist/bin/next', 'start', '-p', '3000'], {
    cwd: 'apps/web',
    env: { ...env, NODE_ENV: 'production' },
  });
  await waitFor('http://localhost:3000/login', 'dashboard');
  console.log('[e2e] Importing the demo data');
  execFileSync(process.execPath, ['packages/core/dist/seed.js'], { env, stdio: 'inherit' });
  if (process.env.SHOTS) start('worker', ['apps/worker/dist/main.js']);
  // Sessions saved by the last run belong to a database that was just reset.
  rmSync('var/e2e-auth', { recursive: true, force: true });
  console.log('[e2e] Running the browser tests');
  const extra = process.argv.slice(2);
  try {
    execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '-c', 'e2e', ...extra], {
      env: { ...env, NODE_ENV: 'test' },
      stdio: 'inherit',
    });
    code = 0;
  } catch {
    code = 1;
  }
} catch (e) {
  console.error(`[e2e] ${e instanceof Error ? e.message : e}`);
} finally {
  stopAll();
  // Set the exit code first: the process may end on its own before the timer runs.
  process.exitCode = code;
  setTimeout(() => process.exit(code), 1500).unref();
}
