#!/usr/bin/env node
// Load test for the busiest read routes (C-08). Signs in with the development person picker, then runs autocannon
// against each route in turn and prints a Markdown table of requests per second, latency and errors.
//
//   API_URL=http://localhost:4400 node scripts/load-test.mjs [seconds] [connections]
//
// Requests carry X-Forwarded-For from 1,000 simulated client addresses. The API trusts that header only from the
// loopback proxy (the dashboard), so this models many people behind the dashboard; without it every request would
// count against one address's rate limit (300 a minute) and the test would measure the limiter. A last, short run
// from one address checks that the limiter still answers 429.
import os from 'node:os';
import autocannon from 'autocannon';

const API = process.env.API_URL ?? 'http://localhost:4400';
const SECONDS = Number(process.argv[2] ?? 20);
const CONNECTIONS = Number(process.argv[3] ?? 20);
const ORIGIN = 'http://localhost:3000';

async function signIn() {
  const users = await (await fetch(`${API}/auth/users`)).json();
  const admin = users.find((u) => u.role === 'admin');
  if (!admin) throw new Error('No admin in the person picker. Is DEMO_SIGN_IN on?');
  const r = await fetch(`${API}/auth/dev-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email: admin.email }),
  });
  if (!r.ok) throw new Error(`Sign-in failed: ${r.status}`);
  return r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

const run = (title, path, cookie, { manyClients = true, seconds = SECONDS, connections = CONNECTIONS } = {}) =>
  new Promise((resolve, reject) => {
    let n = 0;
    autocannon(
      {
        url: API,
        connections,
        duration: seconds,
        headers: { cookie, origin: ORIGIN },
        requests: [
          {
            method: 'GET',
            path,
            setupRequest: (req) =>
              manyClients
                ? { ...req, headers: { ...req.headers, 'x-forwarded-for': `10.20.${(n >> 8) % 4}.${n++ % 250}` } }
                : req,
          },
        ],
      },
      (err, res) => (err ? reject(err) : resolve({ title, path, res })),
    );
  });

const cookie = await signIn();
const someTender = (await (await fetch(`${API}/tenders?limit=1&sort=score`, { headers: { cookie } })).json()).items[0]
  .id;

const SCENARIOS = [
  ['Tender list, first page (with total)', '/tenders?view=software&limit=25'],
  ['Tender list, second page', null], // filled in below with a real cursor
  ['Search, common word', '/tenders?view=all&q=portal&limit=25'],
  ['Search, no matches', '/tenders?view=all&q=zzqx_nothing&limit=25'],
  ['Filters and closing sort', '/tenders?teamStatus=new,reviewing&closing=30d&sort=closing&limit=25'],
  ['Tender page', `/tenders/${someTender}`],
  ['Home', '/home'],
  ['Review queue', '/review-queue'],
];
const firstPage = await (await fetch(`${API}/tenders?view=software&limit=25`, { headers: { cookie } })).json();
SCENARIOS[1][1] = `/tenders?view=software&limit=25&cursor=${firstPage.nextCursor}`;

const rows = [];
for (const [title, path] of SCENARIOS) {
  const { res } = await run(title, path, cookie);
  rows.push({
    title,
    rps: Math.round(res.requests.average),
    p50: res.latency.p50,
    p975: res.latency.p97_5,
    p99: res.latency.p99,
    max: res.latency.max,
    non2xx: res.non2xx,
    errors: res.errors + res.timeouts,
    total: res.requests.total,
  });
  console.error(`${title}: ${Math.round(res.requests.average)} req/s, p99 ${res.latency.p99} ms`);
}

// One address, more than its 300 a minute: the limiter must answer 429 for the rest.
const limited = (await run('One address', '/home', cookie, { manyClients: false, seconds: 5, connections: 5 })).res;

const cpu = os.cpus();
console.log(
  `Machine: ${cpu[0]?.model ?? 'unknown'} (${cpu.length} threads), ${Math.round(os.totalmem() / 2 ** 30)} GB,`,
);
console.log(`${os.type()} ${os.release()}, Node ${process.version}. ${CONNECTIONS} connections, ${SECONDS} s a route.`);
console.log('');
console.log('| Route | Req/s | p50 ms | p97.5 ms | p99 ms | Max ms | Non-2xx | Errors |');
console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
for (const r of rows)
  console.log(`| ${r.title} | ${r.rps} | ${r.p50} | ${r.p975} | ${r.p99} | ${r.max} | ${r.non2xx} | ${r.errors} |`);
console.log('');
console.log(
  `One address for 5 s: ${limited.requests.total} requests, ${limited.requests.total - limited.non2xx} answered, ` +
    `${limited.non2xx} refused (429 expected after 300).`,
);
