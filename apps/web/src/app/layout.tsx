import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Tender Desk', template: '%s · Tender Desk' },
  description: 'Software tender finder: GeM and state portal watch, evidence-backed reading, WhatsApp alerts.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f6f6f3' };

/** Every page renders per request, so each gets its own CSP nonce (proxy.ts). An internal tool can afford it. */
export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
