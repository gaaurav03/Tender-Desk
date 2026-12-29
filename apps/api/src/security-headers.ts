import type { NextFunction, Request, Response } from 'express';
import { env } from '@tf/config';

/**
 * Headers on every API response (S-06). The API returns JSON and documents, never pages, so its policy allows
 * nothing to run or load, and nothing may frame it. The document route narrows this further per file type.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('cross-origin-resource-policy', 'same-origin');
  if (env().WEB_URL.startsWith('https://')) {
    res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

/**
 * For a stored document opened in the browser. An image gets a sandbox: even an SVG-like trick could not run
 * script. A PDF keeps the browser's own viewer working (Chromium will not show a PDF in a sandboxed page), with
 * nothing else allowed.
 */
export function documentCsp(type: string): string {
  if (type === 'application/pdf') return "default-src 'none'; object-src 'self'; frame-ancestors 'none'";
  return "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";
}
