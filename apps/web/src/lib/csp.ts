/**
 * The dashboard's Content-Security-Policy (S-06). Scripts run only from this origin with this request's nonce
 * ('strict-dynamic' lets those scripts load the app's own chunks); no plugins, no framing, no other origins.
 * Styles allow inline because React sets style attributes; that cannot run code.
 */
export function dashboardCsp(nonce: string, opts: { dev: boolean; https: boolean }): string {
  const directives = [
    `default-src 'self'`,
    // Development only: React's fast refresh evaluates code.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `connect-src 'self'${opts.dev ? ' ws:' : ''}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(opts.https ? ['upgrade-insecure-requests'] : []),
  ];
  return directives.join('; ');
}

/** 16 random bytes, base64: a new one for every page request. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export const HSTS = 'max-age=31536000; includeSubDomains';
