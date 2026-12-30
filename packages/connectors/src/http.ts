import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import { BlockedAddressError, guardedLookup, isBlockedAddress, resolvePublic, type Resolver } from './net-guard';

/** Polite HTTP for public portal pages (PRD §5 "Request limits and retries"). */

export interface RawPage {
  url: string;
  status: number;
  fetchedAt: Date;
  contentType: string;
  body: Buffer;
  hash: string;
  /** The portal's own clock, from its Date header (EC-24). */
  serverDate?: Date | null;
}

export class PortalBlockedError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export class RateLimitedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Rate limited; retry after ${Math.round(retryAfterMs / 1000)}s`);
  }
}
export class DisallowedUrlError extends Error {}

export interface HttpPolicy {
  minGapMs: number; // at least 2 s between requests to one portal
  jitterMs: number; // plus up to 1 s random delay
  pageTimeoutMs: number;
  documentTimeoutMs: number;
  retryDelaysMs: number[]; // timeouts and 5xx: 10 s, 1 min, 5 min
  maxBytes: number;
}

export const DEFAULT_POLICY: HttpPolicy = {
  minGapMs: 2000,
  jitterMs: 1000,
  pageTimeoutMs: 30_000,
  documentTimeoutMs: 120_000,
  retryDelaysMs: [10_000, 60_000, 300_000],
  maxBytes: 200 * 1024 * 1024,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One queue per portal host: one request at a time, a minimum gap plus jitter.
 * Downloads only from approved hosts (S-08): http(s) on the standard ports, no credentials in the address, never a
 * private or local address (checked again when the socket connects), at most 5 redirects each checked, and the body
 * read as a stream that stops at the size limit.
 */
export class PoliteClient {
  private last = new Map<string, number>();
  private chains = new Map<string, Promise<unknown>>();
  private agent: Agent;

  constructor(
    private opts: {
      userAgent: string;
      approvedHosts: string[];
      /** Development and tests only: the stand-in portal runs on this machine. */
      allowPrivateHosts: boolean;
      policy?: Partial<HttpPolicy>;
      /** A stand-in DNS for tests. */
      resolver?: Resolver;
    },
  ) {
    this.agent = new Agent(opts.allowPrivateHosts ? {} : { connect: { lookup: guardedLookup(opts.resolver) } });
  }

  get policy(): HttpPolicy {
    return { ...DEFAULT_POLICY, ...this.opts.policy };
  }

  async assertAllowed(raw: string): Promise<URL> {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new DisallowedUrlError(`Scheme not allowed: ${url.protocol}`);
    if (url.username || url.password) throw new DisallowedUrlError('A user name or password in the address');
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!this.opts.approvedHosts.some((h) => host === h || host.endsWith(`.${h}`)))
      throw new DisallowedUrlError(`Host not approved: ${host}`);
    if (!this.opts.allowPrivateHosts) {
      if (url.port && url.port !== '80' && url.port !== '443')
        throw new DisallowedUrlError(`Port not allowed: ${url.port}`);
      // A literal address never reaches the DNS lookup, so it is checked here.
      if (isIP(host)) {
        if (isBlockedAddress(host)) throw new DisallowedUrlError(`Private network address blocked: ${host}`);
      } else {
        await resolvePublic(host, this.opts.resolver).catch((e: Error) => {
          throw e instanceof BlockedAddressError ? new DisallowedUrlError(e.message) : e;
        });
      }
    }
    return url;
  }

  /** Serialises requests per host and enforces the gap. */
  private schedule<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(host) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const p = this.policy;
        const wait = (this.last.get(host) ?? 0) + p.minGapMs + Math.random() * p.jitterMs - Date.now();
        if (wait > 0) await sleep(wait);
        try {
          return await fn();
        } finally {
          this.last.set(host, Date.now());
        }
      });
    this.chains.set(host, next);
    return next;
  }

  /**
   * `headers` are extra request headers, such as a licensed feed's key. They go only to the host first asked: a
   * redirect to another host is followed without them, so a key never leaves for a host it was not meant for.
   */
  async get(raw: string, kind: 'page' | 'document' = 'page', headers: Record<string, string> = {}): Promise<RawPage> {
    const p = this.policy;
    let attempt = 0;
    for (;;) {
      try {
        return await this.once(raw, kind, headers);
      } catch (e) {
        const retryable =
          !(e instanceof PortalBlockedError || e instanceof DisallowedUrlError || e instanceof RateLimitedError) &&
          (e instanceof TransientError ||
            (e as Error).name === 'TimeoutError' ||
            (e as Error).name === 'AbortError' ||
            /fetch failed|ECONNRESET|ECONNREFUSED/.test(String(e)));
        if (!retryable || attempt >= p.retryDelaysMs.length) throw e;
        await sleep(p.retryDelaysMs[attempt++]!);
      }
    }
  }

  private async once(raw: string, kind: 'page' | 'document', extra: Record<string, string>): Promise<RawPage> {
    let url = await this.assertAllowed(raw);
    const firstHost = url.host;
    const p = this.policy;
    for (let hop = 0; hop < 5; hop++) {
      const signal = AbortSignal.timeout(kind === 'page' ? p.pageTimeoutMs : p.documentTimeoutMs);
      const res = await this.schedule(url.host, () =>
        fetch(url, {
          redirect: 'manual',
          dispatcher: this.agent,
          headers: {
            ...(url.host === firstHost ? extra : {}),
            'user-agent': this.opts.userAgent,
            accept: kind === 'page' ? 'text/html,application/json' : '*/*',
          },
          signal,
        }).catch((e: Error & { cause?: unknown }) => {
          // Refused by the connection-time check: not a network fault, so never retried.
          if (e.cause instanceof BlockedAddressError) throw new DisallowedUrlError(e.cause.message);
          throw e;
        }),
      );
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = await this.assertAllowed(new URL(res.headers.get('location')!, url).toString());
        continue;
      }
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'));
        throw new RateLimitedError(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 15 * 60_000);
      }
      if (res.status === 403 || res.status === 401)
        throw new PortalBlockedError(`Portal refused access (${res.status})`, res.status);
      if (res.status >= 500) throw new TransientError(`Portal error ${res.status}`);
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > p.maxBytes) {
        await res.body?.cancel();
        throw new TooLargeError(p.maxBytes);
      }
      const body = await readCapped(res.body, p.maxBytes);
      return {
        url: url.toString(),
        status: res.status,
        fetchedAt: new Date(),
        contentType: res.headers.get('content-type') ?? '',
        serverDate: parseHttpDate(res.headers.get('date')),
        body,
        hash: createHash('sha256').update(body).digest('hex'),
      };
    }
    throw new Error('Too many redirects');
  }
}

export class TransientError extends Error {}
export class TooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`File larger than ${Math.round(maxBytes / (1024 * 1024))} MB`);
  }
}

/** Reads a body as it arrives and stops as soon as it passes the limit, whatever the headers claimed. */
async function readCapped(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Buffer> {
  if (!stream) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new TooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

function parseHttpDate(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
