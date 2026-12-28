import type { NextFunction, Request, Response } from 'express';

/**
 * Fixed-window rate limits, in memory (phase 1, S-05). One API process serves the dashboard, so memory is
 * enough; with several API processes this moves to PostgreSQL or Redis. See docs/plan/phase-1-spec.md.
 *
 * The client address: requests arrive through the dashboard's /api rewrite on the loopback interface, so the
 * app trusts loopback proxies only (`trust proxy = loopback`) and Express takes the right-most X-Forwarded-For
 * entry, the one the dashboard or the host's load balancer added. Entries a client adds are further left.
 */

export interface Limit {
  /** Requests allowed per window. */
  max: number;
  windowMs: number;
}

export interface RateLimits {
  signIn: Limit;
  upload: Limit;
  webhook: Limit;
  general: Limit;
}

export const DEFAULT_LIMITS: RateLimits = {
  signIn: { max: 10, windowMs: 60_000 },
  upload: { max: 30, windowMs: 3_600_000 },
  webhook: { max: 300, windowMs: 60_000 },
  general: { max: 300, windowMs: 60_000 },
};

type Bucket = keyof RateLimits;

/** Which limit a request counts against. Uploads are the routes that accept files. */
export function bucketFor(method: string, path: string): Bucket {
  if (path.startsWith('/auth/') && method !== 'GET') return 'signIn';
  if (path.startsWith('/auth/google/')) return 'signIn';
  if (path.startsWith('/webhooks/')) return 'webhook';
  if (method === 'POST' && (path === '/tenders' || /^\/tenders\/[^/]+\/documents$/.test(path))) return 'upload';
  return 'general';
}

export function rateLimiter(limits: RateLimits = DEFAULT_LIMITS) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let sweptAt = Date.now();
  return function limit(req: Request, res: Response, next: NextFunction) {
    const now = Date.now();
    // Drop finished windows now and then, so the map cannot grow without end.
    if (now - sweptAt > 60_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      sweptAt = now;
    }
    if (req.path === '/health') return next();
    const bucket = bucketFor(req.method, req.path);
    const { max, windowMs } = limits[bucket];
    const key = `${bucket}:${req.ip ?? 'unknown'}`;
    let h = hits.get(key);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + windowMs };
      hits.set(key, h);
    }
    h.count++;
    res.setHeader('ratelimit-limit', String(max));
    res.setHeader('ratelimit-remaining', String(Math.max(0, max - h.count)));
    if (h.count > max) {
      const retry = Math.ceil((h.resetAt - now) / 1000);
      res.setHeader('retry-after', String(retry));
      res.status(429).json({
        code: 'RATE_LIMITED',
        message: `Too many requests. Try again in ${retry} seconds.`,
        fieldErrors: {},
        requestId: (req as Request & { id?: string }).id ?? null,
      });
      return;
    }
    next();
  };
}
