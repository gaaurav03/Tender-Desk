#!/usr/bin/env node
/**
 * Smoke test of a running deployment, from outside, through the dashboard address only (T-06).
 *
 *   npm run smoke -- https://tender-finder-xrgj.onrender.com
 *   npm run smoke                       # http://localhost:3000, with `npm run dev` running
 *
 * Read-only: it signs in as a guest and changes nothing. A free host that was asleep can take a minute to answer the
 * first request, so the first check waits up to 90 seconds. Exits non-zero on the first check that fails.
 */
const BASE = (process.argv[2] ?? process.env.SMOKE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const LIVE = BASE.startsWith('https://');
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/;
let passed = 0;
let cookie = '';

function check(cond, label, detail) {
  if (!cond) {
    console.error(`  ✗ ${label}${detail !== undefined ? `\n      ${String(detail).slice(0, 400)}` : ''}`);
    process.exit(1);
  }
  passed++;
  console.log(`  ✓ ${label}`);
}

async function get(path, opts = {}) {
  return fetch(BASE + path, {
    redirect: 'manual',
    ...opts,
    headers: { ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
  });
}

async function firstAnswer() {
  const until = Date.now() + 90_000;
  for (;;) {
    try {
      return await get('/', { timeoutMs: 30_000 });
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}

console.log(`Smoke test of ${BASE}`);

console.log('Public pages');
const landing = await firstAnswer();
const landingHtml = await landing.text();
check(landing.status === 200, 'the landing page answers 200', landing.status);
check(/software tenders/i.test(landingHtml), 'it says what the tool does');
// A public page carries no personal data: no email address anywhere in it, scripts included.
const email = landingHtml.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
check(!email, 'it shows no email address', email?.[0]);
if (LIVE) {
  check(/max-age=\d+/.test(landing.headers.get('strict-transport-security') ?? ''), 'HTTPS is enforced (HSTS)');
  check(!!landing.headers.get('content-security-policy'), 'a content security policy is sent');
}
const login = await get('/login');
check(login.status === 200, 'the sign-in page answers 200', login.status);

console.log('Health');
const health = await get('/api/health');
const h = await health.json().catch(() => ({}));
check(health.status === 200 && h.ok === true, 'the API, the database and the worker are up', JSON.stringify(h));
check(h.worker === 'ok', 'the worker has checked in within 5 minutes', h.worker);

console.log('Sign-in rules');
const options = await (await get('/api/auth/options')).json();
if (LIVE) check(options.demo === false, 'the development sign-in is off');
check((await get('/home')).status >= 300, 'the dashboard needs a session');
check((await get('/api/tenders')).status === 401, 'the API refuses a request without a session');

if (options.guest) {
  console.log('Guest view');
  const guest = await get('/api/auth/guest', { method: 'POST', headers: { origin: BASE } });
  check(guest.ok, 'a visitor can look around as a guest', guest.status);
  cookie = (guest.headers.getSetCookie?.() ?? [guest.headers.get('set-cookie') ?? ''])
    .map((c) => c.split(';')[0])
    .join('; ');
  const home = await get('/api/home');
  check(home.status === 200, 'home loads for a guest', home.status);
  const list = await (await get('/api/tenders?limit=5')).json();
  check(Array.isArray(list.items) && list.items.length > 0, 'there are tenders to look at', list.total);
  const detail = await (await get(`/api/tenders/${list.items[0].id}`)).json();
  const portal = detail.tender?.portal_url;
  const host = portal ? new URL(portal).hostname : '';
  check(!portal || !PRIVATE.test(host) || !LIVE, 'no tender links to a private or local address (U-03)', portal);
  const missing = await get('/no-such-page-' + Date.now());
  check(missing.status === 404, 'an unknown address is a 404 page (U-06)', missing.status);
  const unknownApi = await get('/api/no-such-route');
  const u = await unknownApi.json().catch(() => ({}));
  check(
    unknownApi.status === 404 && !/Cannot GET/.test(JSON.stringify(u)),
    'an unknown API route says so in words',
    JSON.stringify(u),
  );
  const people = await get('/api/users');
  check(people.status === 401 || people.status === 403, "a guest cannot list the team's details", people.status);
} else {
  console.log('Guest view is switched off here; skipped.');
}

console.log(`\nAll ${passed} checks passed.`);
