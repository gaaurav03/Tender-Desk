import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll } from 'vitest';
import { closeDb } from '@tf/db';
import request from 'supertest';
import { enterAsGuest, setEnv, signIn, startApi, USERS } from './test-helpers';

/**
 * Who may call each route, read from the decorators of the compiled controllers. A new route fails this test
 * until someone decides its access and adds it here, so nothing becomes public or guest-readable by accident.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const http = require('../dist/http.js') as typeof import('./http');
// Every compiled controller file, found rather than listed, so a new controller file is covered without an edit.
const CONTROLLER_FILES = readdirSync(join(__dirname, '..', 'dist')).filter((f) => f.endsWith('.controller.js'));
const CONTROLLERS = CONTROLLER_FILES.flatMap((f) =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Object.values(require(`../dist/${f}`) as Record<string, unknown>).filter(
    (v): v is new () => object => typeof v === 'function',
  ),
);
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];

interface Route {
  route: string;
  access: string;
}
function routeTable(): Route[] {
  const out: Route[] = [];
  for (const C of CONTROLLERS) {
    const prefix = String(Reflect.getMetadata('path', C) ?? '/').replace(/^\/?/, '/');
    for (const name of Object.getOwnPropertyNames(C.prototype)) {
      const fn = (C.prototype as Record<string, unknown>)[name];
      if (name === 'constructor' || typeof fn !== 'function') continue;
      const path = Reflect.getMetadata('path', fn) as string | undefined;
      if (path === undefined) continue;
      const method = METHODS[Reflect.getMetadata('method', fn) as number] ?? '?';
      const meta = (key: string) => Reflect.getMetadata(key, fn) ?? Reflect.getMetadata(key, C);
      const full = `${prefix}/${path}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
      const access = meta(http.ACCESS_KEYS.public)
        ? 'public'
        : [meta(http.ACCESS_KEYS.guest) ? `guest:${meta(http.ACCESS_KEYS.guest)}` : null, meta(http.ACCESS_KEYS.roles)]
            .filter(Boolean)
            .join(' ') || 'member';
      out.push({ route: `${method} ${full}`, access });
    }
  }
  return out.sort((a, b) => a.route.localeCompare(b.route));
}

const PUBLIC = [
  'GET /auth/google/callback', // checks the signed state cookie, then Google's signed ID token
  'GET /auth/google/start',
  'GET /auth/options',
  'GET /auth/users', // 404 unless demo sign-in is on, which production refuses
  'GET /files/:token', // the signed, expiring token is the permission
  'GET /webhooks/whatsapp', // Meta's verify handshake
  'POST /auth/dev-login',
  'POST /auth/guest',
  'POST /auth/logout',
  'POST /webhooks/whatsapp', // signed by Meta (X-Hub-Signature-256)
];
const GUEST_READ = [
  'GET /demo/portal',
  'GET /documents/:id/link',
  'GET /documents/:id/pages/:page',
  'GET /home',
  'GET /me',
  'GET /reports',
  'GET /reports/targets',
  'GET /review-queue',
  'GET /sources',
  'GET /tenders',
  'GET /tenders/:id',
];

describe('S-01 every route has a decided access level', () => {
  const table = routeTable();

  it('finds the routes', () => {
    expect(table.length).toBeGreaterThan(40);
  });

  it('only the listed routes are public', () => {
    expect(table.filter((r) => r.access === 'public').map((r) => r.route)).toEqual(PUBLIC);
  });

  it('guests read only the listed routes, and change nothing but the sample portal', () => {
    const guest = table.filter((r) => r.access.startsWith('guest:'));
    expect(guest.filter((r) => r.access.startsWith('guest:read')).map((r) => r.route)).toEqual(GUEST_READ);
    expect(guest.filter((r) => !r.access.startsWith('guest:read')).map((r) => r.route)).toEqual(['POST /demo/portal']);
    for (const r of guest.filter((x) => x.access.startsWith('guest:read'))) expect(r.route).toMatch(/^GET /);
  });

  it('admin-only work needs the admin role', () => {
    const adminOnly = table.filter((r) => r.access.includes('admin')).map((r) => r.route);
    for (const r of [
      'POST /users',
      'PUT /users/:id',
      'PUT /settings/:key',
      'POST /users/:id/sign-out',
      'POST /demo/portal',
    ]) {
      expect(adminOnly).toContain(r);
    }
  });
});

describe('S-01 every closed route refuses the wrong caller', () => {
  let app: INestApplication;
  beforeAll(async () => {
    setEnv({ GUEST_ACCESS: 'true' });
    app = await startApi();
  });
  afterAll(async () => {
    setEnv({ GUEST_ACCESS: undefined });
    await app.close();
    await closeDb();
  });

  it('gets 403 from each route not open to guests', async () => {
    const g = await enterAsGuest(app);
    const closed = routeTable().filter((r) => r.access !== 'public' && !r.access.startsWith('guest:'));
    expect(closed.length).toBeGreaterThan(30);
    const uuid = '11111111-1111-4111-8111-111111111111';
    for (const { route } of closed) {
      const [method, path] = route.split(' ') as [string, string];
      const url = path.replace(/:[a-zA-Z]+/g, uuid);
      const r = await g.agent[method.toLowerCase() as 'get' | 'post' | 'put' | 'delete' | 'patch'](url)
        .set('origin', 'http://localhost:3000')
        .set('x-csrf-token', g.csrf)
        .send({});
      expect({ route, status: r.status, code: r.body.code }).toEqual({ route, status: 403, code: 'GUEST' });
    }
  });

  const uuid = '11111111-1111-4111-8111-111111111111';
  const call = (agent: ReturnType<typeof request.agent> | ReturnType<typeof request>, route: string) => {
    const [method, path] = route.split(' ') as [string, string];
    const m = method.toLowerCase() as 'get' | 'post' | 'put' | 'delete' | 'patch';
    return agent[m](path.replace(/:[a-zA-Z]+/g, uuid)).set('origin', 'http://localhost:3000');
  };

  it('gets 401 from each non-public route without a session', async () => {
    const anyone = request(app.getHttpServer());
    for (const { route } of routeTable().filter((r) => r.access !== 'public')) {
      const r = await call(anyone, route).send({});
      expect({ route, status: r.status }).toEqual({ route, status: 401 });
    }
  });

  it('a member gets 403 from each reviewer and admin route', async () => {
    const m = await signIn(app, USERS.member);
    const higher = routeTable().filter((r) => /\b(reviewer|admin)\b/.test(r.access));
    expect(higher.length).toBeGreaterThan(20);
    for (const { route } of higher) {
      const r = await call(m.agent, route).set('x-csrf-token', m.csrf).send({});
      expect({ route, status: r.status, code: r.body.code }).toEqual({ route, status: 403, code: 'FORBIDDEN' });
    }
  });

  it('a reviewer gets 403 from each admin route', async () => {
    const rv = await signIn(app, USERS.reviewer);
    for (const { route } of routeTable().filter((r) => /\badmin\b/.test(r.access))) {
      const r = await call(rv.agent, route).set('x-csrf-token', rv.csrf).send({});
      expect({ route, status: r.status, code: r.body.code }).toEqual({ route, status: 403, code: 'FORBIDDEN' });
    }
  });
});
