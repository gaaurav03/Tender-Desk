import { NextResponse, type NextRequest } from 'next/server';
import { dashboardCsp, HSTS, newNonce } from './lib/csp';

/**
 * Runs before every page. Two jobs:
 * - Server-side gate: no session cookie, no dashboard. The API still checks the session and role on every request.
 * - Security headers (S-06): a Content-Security-Policy with a fresh nonce, which Next.js reads from the request
 *   headers and puts on its own scripts, and HSTS when the site is reached over https.
 */
/** The tab and home-screen icons: public, and asked for before anyone signs in. */
const ICONS = new Set(['/favicon.ico', '/icon.svg', '/apple-icon.png']);

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // The API sets its own headers; the rewrite passes them through.
  if (pathname.startsWith('/api') || pathname.startsWith('/_next') || ICONS.has(pathname)) {
    return NextResponse.next();
  }

  // The landing page and the sign-in page are public; every dashboard page needs a session.
  const isPublic = pathname === '/' || pathname.startsWith('/login');
  if (!isPublic && !req.cookies.get('tf_session')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = newNonce();
  const https = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  const csp = dashboardCsp(nonce, { dev: process.env.NODE_ENV !== 'production', https });
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('content-security-policy', csp);
  if (https) res.headers.set('strict-transport-security', HSTS);
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png).*)'] };
