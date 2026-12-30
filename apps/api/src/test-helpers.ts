import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { DEFAULT_LIMITS, type RateLimits } from './rate-limit';

export { DEFAULT_LIMITS };

/**
 * Helpers for the API integration tests (*.itest.ts). The app is the compiled one in dist/, because Nest's
 * dependency injection needs the decorator metadata that `tsc` emits and the test transformer does not.
 * Run `npm run build` first; `npm run test:integration` does not build.
 */

export const USERS = {
  admin: 'asha@northwind.example',
  reviewer: 'vikram@northwind.example',
  reviewer2: 'rohan@northwind.example',
  member: 'neha@northwind.example',
} as const;

/** Tests sign in many times a minute from one address, so limits are high unless a test passes its own. */
const RELAXED = { max: 10_000, windowMs: 60_000 };
export async function startApi(rateLimits?: RateLimits): Promise<INestApplication> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createApp } = require('../dist/app.js') as typeof import('./app');
  const app = await createApp({
    logger: false,
    rateLimits: rateLimits ?? { signIn: RELAXED, upload: RELAXED, webhook: RELAXED, general: RELAXED },
  });
  await app.init();
  return app;
}

export interface Signed {
  agent: TestAgent;
  csrf: string;
}

const cookieValue = (setCookie: string[] | string | undefined, name: string) => {
  const all = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const c = all.find((x) => x.startsWith(`${name}=`));
  return c ? decodeURIComponent(c.split(';')[0]!.slice(name.length + 1)) : '';
};

/** Sign in with the development person picker and keep the cookies, like a browser. */
export async function signIn(app: INestApplication, email: string): Promise<Signed> {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.post('/auth/dev-login').set('origin', 'http://localhost:3000').send({ email });
  if (r.status >= 300) throw new Error(`sign-in failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return { agent, csrf: cookieValue(r.headers['set-cookie'], 'tf_csrf') };
}

/** Start a guest session, like the "Look around as a guest" button. */
export async function enterAsGuest(app: INestApplication): Promise<Signed> {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.post('/auth/guest').set('origin', 'http://localhost:3000');
  if (r.status >= 300) throw new Error(`guest sign-in failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { agent, csrf: cookieValue(r.headers['set-cookie'], 'tf_csrf') };
}

/** Change settings for the running app: the compiled app reads them through the same @tf/config module. */
export function setEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('@tf/config') as typeof import('@tf/config')).resetEnv();
}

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

export interface Route {
  route: string;
  access: string;
}
export function routeTable(): Route[] {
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
