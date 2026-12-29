import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '@tf/db';
import { documentCsp } from './security-headers';
import { setEnv, startApi } from './test-helpers';

let app: INestApplication;
beforeAll(async () => {
  app = await startApi();
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('S-06 API security headers', () => {
  it('S-06 every response, errors included, allows nothing to run, load or frame it', async () => {
    for (const path of ['/auth/options', '/tenders', '/no-such-route']) {
      const r = await request(app.getHttpServer()).get(path);
      expect(r.headers['content-security-policy'], path).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(r.headers['x-powered-by']).toBeUndefined();
    }
  });

  it('S-06 HSTS only when the site is served over https', async () => {
    expect(
      (await request(app.getHttpServer()).get('/auth/options')).headers['strict-transport-security'],
    ).toBeUndefined();
    setEnv({ WEB_URL: 'https://tenders.example.com' });
    try {
      const r = await request(app.getHttpServer()).get('/auth/options');
      expect(r.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    } finally {
      setEnv({ WEB_URL: undefined });
    }
  });

  it('S-06 an image opened from the documents is sandboxed; a PDF keeps only the browser viewer', () => {
    expect(documentCsp('image/png')).toMatch(/^sandbox;/);
    expect(documentCsp('application/pdf')).not.toMatch(/sandbox|script/);
  });
});
