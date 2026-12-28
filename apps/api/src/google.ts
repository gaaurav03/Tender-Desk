import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '@tf/config';

/**
 * Google sign-in with OpenID Connect: the authorization-code flow with PKCE (D-013, S-05).
 *
 * 1. /auth/google/start makes a random state, nonce and PKCE verifier, keeps them in a signed cookie that lasts
 *    ten minutes, and sends the browser to Google.
 * 2. Google sends the browser back to /auth/google/callback with a code and the state.
 * 3. The callback checks the state against the cookie (this is what stops a forged sign-in), swaps the code
 *    and verifier for an ID token at Google's token endpoint, and verifies the token's signature, issuer,
 *    audience, expiry and nonce. Only then is the email trusted, and only if Google says it is verified.
 * The caller then lets in invited, active users only.
 */

export const OIDC_COOKIE = 'tf_oidc';
const OIDC_MINUTES = 10;

export function googleEnabled(): boolean {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

/** Google sends people back here, through the dashboard's /api proxy so the cookies are the site's own. */
export const redirectUri = () => `${env().WEB_URL}/api/auth/google/callback`;

const b64url = (b: Buffer) => b.toString('base64url');
const mac = (data: string) => createHmac('sha256', env().SESSION_SECRET).update(`oidc:${data}`).digest('base64url');

interface Pending {
  state: string;
  nonce: string;
  verifier: string;
  exp: number;
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Starts sign-in: sets the signed cookie and returns Google's address to send the browser to. */
export function beginGoogleSignIn(res: Response): string {
  const e = env();
  const pending: Pending = {
    state: b64url(randomBytes(24)),
    nonce: b64url(randomBytes(24)),
    verifier: b64url(randomBytes(48)),
    exp: Date.now() + OIDC_MINUTES * 60_000,
  };
  const payload = b64url(Buffer.from(JSON.stringify(pending)));
  res.cookie(OIDC_COOKIE, `${payload}.${mac(payload)}`, {
    httpOnly: true,
    sameSite: 'lax', // sent on Google's top-level redirect back to us
    secure: e.WEB_URL.startsWith('https://'),
    path: '/',
    maxAge: OIDC_MINUTES * 60_000,
  });
  const url = new URL(e.GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: e.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: b64url(createHash('sha256').update(pending.verifier).digest()),
    code_challenge_method: 'S256',
    prompt: 'select_account',
    ...(e.GOOGLE_ALLOWED_DOMAIN ? { hd: e.GOOGLE_ALLOWED_DOMAIN } : {}),
  }).toString();
  return url.toString();
}

/** Why a sign-in failed, as a short code the sign-in page turns into a sentence. Never a token or a secret. */
export class GoogleSignInError extends Error {
  constructor(
    readonly code: 'expired' | 'state' | 'cancelled' | 'exchange' | 'token' | 'unverified' | 'domain',
    detail: string,
  ) {
    super(detail);
  }
}

function readPending(req: Request): Pending {
  const raw = (req.cookies as Record<string, string | undefined>)[OIDC_COOKIE];
  if (!raw) throw new GoogleSignInError('expired', 'no sign-in in progress');
  const [payload, sig] = raw.split('.');
  if (!payload || !sig || !sameText(sig, mac(payload))) throw new GoogleSignInError('state', 'bad cookie signature');
  const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Pending;
  if (p.exp < Date.now()) throw new GoogleSignInError('expired', 'sign-in took longer than ten minutes');
  return p;
}

type Jwks = ReturnType<typeof import('jose', { with: { 'resolution-mode': 'import' } }).createRemoteJWKSet>;
let jwks: { url: string; set: Jwks } | null = null;
async function keys(): Promise<Jwks> {
  const url = env().GOOGLE_JWKS_URL;
  if (jwks?.url !== url) {
    // jose is an ES module; a dynamic import loads it from this CommonJS build.
    const { createRemoteJWKSet } = await import('jose');
    jwks = { url, set: createRemoteJWKSet(new URL(url), { timeoutDuration: 5000 }) };
  }
  return jwks.set;
}

export interface GoogleIdentity {
  email: string;
  name: string | null;
  subject: string;
}

/** Finishes sign-in. Throws GoogleSignInError; returns the verified identity. */
export async function finishGoogleSignIn(req: Request, res: Response): Promise<GoogleIdentity> {
  res.clearCookie(OIDC_COOKIE, { path: '/' }); // one use, whatever happens next
  const e = env();
  const query = req.query as Record<string, string | undefined>;
  if (query.error) throw new GoogleSignInError('cancelled', `Google answered ${query.error}`);
  const pending = readPending(req);
  if (!query.state || !sameText(query.state, pending.state)) throw new GoogleSignInError('state', 'state mismatch');
  if (!query.code) throw new GoogleSignInError('exchange', 'no code');

  // Network call outside any database transaction, with a timeout.
  const r = await fetch(e.GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: query.code,
      redirect_uri: redirectUri(),
      client_id: e.GOOGLE_CLIENT_ID!,
      client_secret: e.GOOGLE_CLIENT_SECRET!,
      code_verifier: pending.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!r?.ok) throw new GoogleSignInError('exchange', `token endpoint answered ${r?.status ?? 'nothing'}`);
  const body = (await r.json().catch(() => ({}))) as { id_token?: unknown };
  if (typeof body.id_token !== 'string') throw new GoogleSignInError('exchange', 'no ID token');

  const { jwtVerify } = await import('jose');
  const issuers = [e.GOOGLE_ISSUER];
  if (e.GOOGLE_ISSUER === 'https://accounts.google.com') issuers.push('accounts.google.com'); // Google uses both
  const claims = await jwtVerify(body.id_token, await keys(), {
    issuer: issuers,
    audience: e.GOOGLE_CLIENT_ID!,
    algorithms: ['RS256'],
    clockTolerance: 60,
  })
    .then((v) => v.payload)
    .catch((err: unknown) => {
      throw new GoogleSignInError('token', `ID token refused: ${err instanceof Error ? err.message : 'unknown'}`);
    });
  if (typeof claims.nonce !== 'string' || !sameText(claims.nonce, pending.nonce)) {
    throw new GoogleSignInError('token', 'nonce mismatch');
  }
  if (claims.email_verified !== true || typeof claims.email !== 'string') {
    throw new GoogleSignInError('unverified', 'Google has not verified this email');
  }
  if (e.GOOGLE_ALLOWED_DOMAIN && claims.hd !== e.GOOGLE_ALLOWED_DOMAIN) {
    throw new GoogleSignInError('domain', 'account is not on the company domain');
  }
  return {
    email: claims.email,
    name: typeof claims.name === 'string' ? claims.name : null,
    subject: String(claims.sub),
  };
}
