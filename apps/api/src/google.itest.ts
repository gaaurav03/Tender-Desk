import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { setEnv, startApi, USERS } from './test-helpers';

/**
 * A stand-in for Google: a JWKS endpoint with our own key and a token endpoint that checks PKCE like Google
 * does. The test plays the browser, so every refusal path can be proven without a Google account.
 */
type Keys = Awaited<ReturnType<typeof generateKeyPair>>;
let idp: Server;
let idpUrl: string;
let good: Keys;
let rogue: Keys;
/** What the token endpoint hands out for each code: the claims, the PKCE challenge, and which key signs. */
const codes = new Map<string, { claims: JWTPayload; challenge: string; key: Keys }>();
let lastTokenRequest: URLSearchParams | null = null;

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
let app: INestApplication;

async function idToken(claims: JWTPayload, key: Keys) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key.privateKey);
}

beforeAll(async () => {
  good = await generateKeyPair('RS256');
  rogue = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  idp = createServer((req, res) => {
    if (req.url === '/jwks') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const form = new URLSearchParams(raw);
      lastTokenRequest = form;
      const entry = codes.get(form.get('code') ?? '');
      const verifier = form.get('code_verifier') ?? '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (!entry || entry.challenge !== challenge || form.get('client_secret') !== 'test-secret') {
        res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid_grant"}');
        return;
      }
      codes.delete(form.get('code')!);
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ id_token: await idToken(entry.claims, entry.key) }));
    });
  });
  await new Promise<void>((r) => idp.listen(0, '127.0.0.1', r));
  idpUrl = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`;
  setEnv({
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_ISSUER: idpUrl,
    GOOGLE_AUTH_URL: `${idpUrl}/auth`,
    GOOGLE_TOKEN_URL: `${idpUrl}/token`,
    GOOGLE_JWKS_URL: `${idpUrl}/jwks`,
  });
  app = await startApi();
});
beforeEach(() => setEnv({ GOOGLE_ALLOWED_DOMAIN: undefined }));
afterAll(async () => {
  setEnv({
    GOOGLE_CLIENT_ID: undefined,
    GOOGLE_CLIENT_SECRET: undefined,
    GOOGLE_ISSUER: undefined,
    GOOGLE_AUTH_URL: undefined,
    GOOGLE_TOKEN_URL: undefined,
    GOOGLE_JWKS_URL: undefined,
  });
  await app.close();
  await new Promise((r) => idp.close(r));
  await closeDb();
});

/** Starts sign-in like a browser and returns what Google would have been sent. */
async function start() {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.get('/auth/google/start');
  expect(r.status).toBe(302);
  const to = new URL(r.headers.location as string);
  return { agent, to, state: to.searchParams.get('state')!, nonce: to.searchParams.get('nonce')! };
}

/** Plays Google: issues a code for these claims, then follows the redirect back to our callback. */
async function finish(
  flow: Awaited<ReturnType<typeof start>>,
  claims: JWTPayload,
  opts: { key?: Keys; state?: string } = {},
) {
  const code = `code-${Math.random()}`;
  codes.set(code, {
    claims: { iss: idpUrl, aud: CLIENT_ID, sub: '1234567890', nonce: flow.nonce, email_verified: true, ...claims },
    challenge: flow.to.searchParams.get('code_challenge')!,
    key: opts.key ?? good,
  });
  const r = await flow.agent.get('/auth/google/callback').query({ code, state: opts.state ?? flow.state });
  expect(r.status).toBe(302);
  return r.headers.location as string;
}

describe('S-05 Google sign-in (OpenID Connect with PKCE)', () => {
  it('sends the browser to Google with state, nonce and an S256 PKCE challenge', async () => {
    const { to } = await start();
    expect(to.origin + to.pathname).toBe(`${idpUrl}/auth`);
    expect(to.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(to.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/google/callback');
    expect(to.searchParams.get('scope')).toBe('openid email profile');
    expect(to.searchParams.get('code_challenge_method')).toBe('S256');
    expect(to.searchParams.get('state')!.length).toBeGreaterThan(20);
    expect(to.searchParams.get('nonce')!.length).toBeGreaterThan(20);
  });

  it('lets an invited person in with their own role, and records it', async () => {
    const flow = await start();
    const back = await finish(flow, { email: USERS.reviewer.toUpperCase() });
    expect(back).toBe('http://localhost:3000/home');
    const me = await flow.agent.get('/me');
    expect(me.body.user.email).toBe(USERS.reviewer);
    expect(me.body.user.role).toBe('reviewer');
    expect(lastTokenRequest?.get('code_verifier')?.length).toBeGreaterThan(40);
    const s = await db().query(`select method from sessions where user_id = $1 order by created_at desc limit 1`, [
      me.body.user.id,
    ]);
    expect(s.rows[0].method).toBe('google');
  });

  it('refuses a verified Google account that was never invited', async () => {
    const flow = await start();
    expect(await finish(flow, { email: 'stranger@gmail.com' })).toBe('http://localhost:3000/login?error=not_invited');
    expect((await flow.agent.get('/me')).status).toBe(401);
  });

  it('refuses a callback whose state does not match the cookie (a forged sign-in)', async () => {
    const flow = await start();
    expect(await finish(flow, { email: USERS.reviewer }, { state: 'forged' })).toMatch(/error=google_state$/);
  });

  it('refuses a callback without the sign-in cookie, as when another browser started it', async () => {
    const flow = await start();
    const stranger = request.agent(app.getHttpServer());
    const r = await stranger.get('/auth/google/callback').query({ code: 'x', state: flow.state });
    expect(r.headers.location).toMatch(/error=google_expired$/);
  });

  it('refuses an ID token signed by any other key', async () => {
    const flow = await start();
    expect(await finish(flow, { email: USERS.reviewer }, { key: rogue })).toMatch(/error=google_token$/);
  });

  it('refuses an ID token meant for another app, or from another issuer, or with another nonce', async () => {
    for (const bad of [{ aud: 'someone-else' }, { iss: 'https://evil.example' }, { nonce: 'replayed' }]) {
      const flow = await start();
      expect(await finish(flow, { email: USERS.reviewer, ...bad })).toMatch(/error=google_token$/);
    }
  });

  it('refuses an email Google has not verified', async () => {
    const flow = await start();
    expect(await finish(flow, { email: USERS.reviewer, email_verified: false })).toMatch(/error=google_unverified$/);
  });

  it('with a company domain set, refuses accounts outside it', async () => {
    setEnv({ GOOGLE_ALLOWED_DOMAIN: 'northwind.example' });
    const outside = await start();
    expect(outside.to.searchParams.get('hd')).toBe('northwind.example');
    expect(await finish(outside, { email: USERS.reviewer })).toMatch(/error=google_domain$/);
    const inside = await start();
    expect(await finish(inside, { email: USERS.reviewer, hd: 'northwind.example' })).toBe('http://localhost:3000/home');
  });

  it('a code can be used once: the sign-in cookie is cleared on the first callback', async () => {
    const flow = await start();
    await finish(flow, { email: 'stranger@gmail.com' });
    const again = await flow.agent.get('/auth/google/callback').query({ code: 'x', state: flow.state });
    expect(again.headers.location).toMatch(/error=google_expired$/);
  });

  it('when Google sign-in is not set up, the start route is 404 and the sign-in page is told', async () => {
    setEnv({ GOOGLE_CLIENT_ID: undefined });
    try {
      expect((await request(app.getHttpServer()).get('/auth/google/start')).status).toBe(404);
      expect((await request(app.getHttpServer()).get('/auth/options')).body.google).toBe(false);
    } finally {
      setEnv({ GOOGLE_CLIENT_ID: CLIENT_ID });
    }
  });
});
