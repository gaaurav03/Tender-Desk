import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// The compiled module: from the TypeScript sources there is no compiled reader to fork, and reads skip the sandbox.
import type * as Sandbox from './sandbox';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sandbox = require('../dist/sandbox') as typeof Sandbox;

const ROOT = resolve(__dirname, '..', '..', '..');

/** Runs a few lines with exactly the reader's Node options and environment, and returns what they report. */
function probe(code: string): Record<string, unknown> {
  const r = spawnSync(process.execPath, [...sandbox.sandboxExecArgv(256), '-e', code], {
    env: { ...sandbox.sandboxEnv(), ROOT },
    encoding: 'utf8',
    timeout: 30_000,
  });
  const line = r.stdout.trim().split('\n').pop() ?? '';
  try {
    return JSON.parse(line) as Record<string, unknown>;
  } catch {
    throw new Error(`probe failed: ${r.stderr || r.stdout}`);
  }
}

const TRY = `
const fs = require('node:fs'), cp = require('node:child_process'), path = require('node:path');
const attempt = (f) => { try { f(); return 'allowed'; } catch (e) { return e.code || e.message; } };
console.log(JSON.stringify({
  databaseUrl: process.env.DATABASE_URL ?? null,
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? null,
  // The project root is where .env lives in development; CI has no .env, so its package.json stands in.
  readProjectRoot: attempt(() => fs.readFileSync(path.join(process.env.ROOT, 'package.json'))),
  readOwnCode: attempt(() => fs.readFileSync(path.join(process.env.ROOT, 'packages', 'documents', 'package.json'))),
  writeOutside: attempt(() => fs.writeFileSync(path.join(process.env.ROOT, 'sandbox-escape.txt'), 'x')),
  startProgram: attempt(() => cp.execFileSync(process.execPath, ['-v'])),
}));`;

describe('S-09 the document reader runs fenced in', () => {
  it('S-09 has no DATABASE_URL or API keys, even when the worker has them', () => {
    process.env.DATABASE_URL ??= 'postgres://secret@db/x';
    process.env.ANTHROPIC_API_KEY = 'sk-test-secret';
    try {
      const r = probe(TRY);
      expect(r.databaseUrl).toBeNull();
      expect(r.anthropicKey).toBeNull();
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  it('S-09 cannot read files outside its own code, write outside the OCR folder, or start programs', () => {
    const r = probe(TRY);
    expect(r.readOwnCode).toBe('allowed');
    expect(r.readProjectRoot).toBe('ERR_ACCESS_DENIED');
    expect(r.writeOutside).toBe('ERR_ACCESS_DENIED');
    expect(r.startProgram).toBe('ERR_ACCESS_DENIED');
  });

  it('S-09 still reads a real PDF through the fenced process', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([595, 842]).drawText('Bid End Date/Time: 05-01-2027 15:00:00 for the web portal work', {
      x: 50,
      y: 780,
      size: 12,
      font,
    });
    const r = await sandbox.extractInSandbox(await doc.save(), 'bid.pdf', { ocr: false, timeoutMs: 60_000 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.pages[0]!.text).toContain('05-01-2027 15:00:00');
  });
});
