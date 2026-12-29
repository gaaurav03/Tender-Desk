import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DisallowedUrlError, PoliteClient, TooLargeError } from './http';
import { isBlockedAddress, type Resolver } from './net-guard';

const FAST = { minGapMs: 0, jitterMs: 0, retryDelaysMs: [] };

/** A stand-in DNS: each name answers with the next address in its list (the last one repeats). */
function fakeDns(answers: Record<string, string[]>): Resolver {
  const calls = new Map<string, number>();
  return (hostname, _options, callback) => {
    const list = answers[hostname];
    if (!list) return callback(Object.assign(new Error(`ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }), []);
    const i = calls.get(hostname) ?? 0;
    calls.set(hostname, i + 1);
    const address = list[Math.min(i, list.length - 1)]!;
    callback(null, [{ address, family: address.includes(':') ? 6 : 4 }]);
  };
}

const guarded = (resolver?: Resolver) =>
  new PoliteClient({
    userAgent: 'test',
    approvedHosts: ['127.0.0.1', '169.254.169.254', '::1', '::ffff:7f00:1', 'portal.example', 'gem.gov.in'],
    allowPrivateHosts: false,
    policy: FAST,
    resolver,
  });

describe('S-08 downloads never reach a private or local address', () => {
  it('knows the blocked ranges in IPv4 and IPv6, including IPv4 written as IPv6', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.9',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a00:1',
      '64:ff9b::7f00:1',
      'not-an-ip',
    ])
      expect(isBlockedAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '164.100.1.1', '2606:4700::1111', '::ffff:808:808'])
      expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it('S-08 refuses links to 127.0.0.1, 169.254.169.254, [::1] and [::ffff:127.0.0.1]', async () => {
    const c = guarded();
    for (const url of [
      'http://127.0.0.1/doc.pdf',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/doc.pdf',
      'http://[::ffff:127.0.0.1]/doc.pdf',
    ])
      await expect(c.get(url, 'document'), url).rejects.toBeInstanceOf(DisallowedUrlError);
  });

  it('S-08 refuses an approved name that resolves to a private address', async () => {
    const c = guarded(fakeDns({ 'portal.example': ['10.0.0.5'] }));
    await expect(c.get('http://portal.example/doc.pdf', 'document')).rejects.toThrow(/Private network address/);
  });

  it('S-08 checks again when connecting: a name that turns private after the first check (DNS rebinding) is refused', async () => {
    const c = guarded(fakeDns({ 'portal.example': ['93.184.216.34', '127.0.0.1'] }));
    const err = await c.get('http://portal.example/doc.pdf', 'document').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DisallowedUrlError);
    expect(String(err)).toMatch(/Private network address/);
  });

  it('S-08 refuses a user name or password in the address, other ports and other schemes', async () => {
    const c = guarded(fakeDns({ 'gem.gov.in': ['164.100.1.1'] }));
    await expect(c.get('https://user:pass@gem.gov.in/doc.pdf')).rejects.toThrow(/user name or password/);
    await expect(c.get('http://gem.gov.in:8080/doc.pdf')).rejects.toThrow(/Port not allowed/);
    await expect(c.get('file:///etc/passwd')).rejects.toThrow(/Scheme not allowed/);
    await expect(c.get('https://evil.example/doc.pdf')).rejects.toThrow(/Host not approved/);
  });
});

describe('S-08 redirects and sizes are limited', () => {
  let server: Server;
  let base: string;
  let bigBytesSent = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end();
      if (req.url === '/away') return res.writeHead(302, { location: 'https://evil.example/x' }).end();
      if (req.url === '/big') {
        // 8 MB with no Content-Length, sent in 64 KB pieces; the client should stop long before the end.
        res.writeHead(200, { 'content-type': 'application/pdf' });
        const chunk = Buffer.alloc(64 * 1024, 1);
        let left = 128;
        const send = () => {
          while (left > 0) {
            left--;
            bigBytesSent += chunk.length;
            if (!res.write(chunk)) return void res.once('drain', send);
          }
          res.end();
        };
        res.on('close', () => (left = 0));
        return send();
      }
      res.writeHead(200, { 'content-type': 'text/html' }).end('<p>ok</p>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  // The stand-in server runs on this machine, so these use the development setting that allows it.
  const local = (maxBytes = 200 * 1024 * 1024) =>
    new PoliteClient({
      userAgent: 'test',
      approvedHosts: ['127.0.0.1'],
      allowPrivateHosts: true,
      policy: { ...FAST, maxBytes },
    });

  it('S-08 stops a redirect loop', async () => {
    await expect(local().get(`${base}/loop`)).rejects.toThrow(/Too many redirects/);
  });

  it('S-08 checks every redirect hop', async () => {
    await expect(local().get(`${base}/away`)).rejects.toThrow(/Host not approved: evil.example/);
  });

  it('S-08 stops an oversized body with no length header as soon as it passes the limit', async () => {
    await expect(local(1024 * 1024).get(`${base}/big`, 'document')).rejects.toBeInstanceOf(TooLargeError);
    await new Promise((r) => setTimeout(r, 200));
    expect(bigBytesSent).toBeLessThan(8 * 1024 * 1024);
  });

  it('still reads a normal page', async () => {
    const page = await local().get(`${base}/ok`);
    expect(page.body.toString()).toBe('<p>ok</p>');
  });
});
