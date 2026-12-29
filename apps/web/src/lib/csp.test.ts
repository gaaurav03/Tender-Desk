import { describe, expect, it } from 'vitest';
import { dashboardCsp, newNonce } from './csp';

describe('S-06 dashboard Content-Security-Policy', () => {
  it('S-06 lets scripts run only with this request nonce, and allows no plugins, framing or other origins', () => {
    const csp = dashboardCsp('abc123', { dev: false, https: true });
    expect(csp).toContain(`script-src 'self' 'nonce-abc123' 'strict-dynamic'`);
    expect(csp).toContain(`object-src 'none'`);
    expect(csp).toContain(`frame-ancestors 'none'`);
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toMatch(/unsafe-eval|\*/);
  });

  it('allows eval and the hot-reload socket only in development, and https upgrades only on https', () => {
    const dev = dashboardCsp('n', { dev: true, https: false });
    expect(dev).toContain(`'unsafe-eval'`);
    expect(dev).toContain('ws:');
    expect(dev).not.toContain('upgrade-insecure-requests');
  });

  it('S-06 a new nonce for every request', () => {
    const seen = new Set(Array.from({ length: 50 }, newNonce));
    expect(seen.size).toBe(50);
    for (const n of seen) expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
