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
