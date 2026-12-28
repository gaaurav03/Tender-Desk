import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '@tf/db';
import { bucketFor } from './rate-limit';
import { DEFAULT_LIMITS, startApi, USERS } from './test-helpers';

let app: INestApplication;
beforeAll(async () => {
  app = await startApi(DEFAULT_LIMITS);
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('S-05: rate limits', () => {
  it('the 11th sign-in attempt in a minute gets 429 with Retry-After', async () => {
    const server = app.getHttpServer();
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      const r = await request(server).post('/auth/dev-login').send({ email: USERS.member });
      codes.push(r.status);
      if (i === 10) {
        expect(r.body.code).toBe('RATE_LIMITED');
        expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
      }
    }
    expect(codes.slice(0, 10).every((c) => c < 300)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('clients behind the proxy are counted separately by their forwarded address', async () => {
    const server = app.getHttpServer();
    const r = await request(server)
      .post('/auth/dev-login')
      .set('x-forwarded-for', '203.0.113.7')
      .send({ email: USERS.member });
    expect(r.status).toBeLessThan(300);
  });

  it('a client cannot dodge the limit by adding its own forwarded address on the left', async () => {
    const server = app.getHttpServer();
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const r = await request(server)
        .post('/auth/dev-login')
        .set('x-forwarded-for', `198.51.100.${i}, 203.0.113.99`)
        .send({ email: USERS.member });
      last = r.status;
    }
    expect(last).toBe(429);
  });

  it('routes fall into the right bucket', () => {
    expect(bucketFor('POST', '/auth/dev-login')).toBe('signIn');
    expect(bucketFor('GET', '/auth/google/start')).toBe('signIn');
    expect(bucketFor('POST', '/tenders')).toBe('upload');
    expect(bucketFor('POST', '/tenders/abc/documents')).toBe('upload');
    expect(bucketFor('POST', '/webhooks/whatsapp')).toBe('webhook');
    expect(bucketFor('GET', '/tenders')).toBe('general');
  });
});
