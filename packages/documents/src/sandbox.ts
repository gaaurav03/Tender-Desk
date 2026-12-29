import { fork } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { extractDocument, type ExtractResult } from './extract';
import { tessdataRoot } from './ocr';

/**
 * PRD §12 Security: "Open documents in a separate process with no network, 2 GB memory and a
 * 5-minute limit." A crash, a memory blow-up or an endless loop in a hostile file kills only the
 * child; the worker records the file as unreadable and carries on with the others.
 */
export interface SandboxOptions {
  ocr: boolean;
  timeoutMs?: number;
  memoryMb?: number;
}

const CHILD = join(__dirname, 'sandbox-child.js');

/**
 * Node options for the reader process (S-09). Node's permission model limits it to reading the app's code (the
 * installed packages and our own packages, not the project root with its .env), reading and writing only the
 * OCR language folder, and starting worker threads and native modules, which OCR and PDF rendering need. No
 * child processes. The document itself arrives over IPC, so the reader needs no access to it on disk. Memory is
 * capped for the heap and for the young generation.
 */
export function sandboxExecArgv(memoryMb = 2048): string[] {
  const root = resolve(__dirname, '..', '..', '..');
  return [
    `--max-old-space-size=${memoryMb}`,
    '--max-semi-space-size=16',
    '--permission',
    `--allow-fs-read=${join(root, 'node_modules')}`,
    `--allow-fs-read=${join(root, 'packages')}`,
    `--allow-fs-read=${tessdataRoot()}`,
    `--allow-fs-write=${tessdataRoot()}`,
    '--allow-worker',
    '--allow-addons',
  ];
}

/** Only what the OS and the runtime need to start; Windows needs SystemRoot to load native modules. */
export function sandboxEnv(): NodeJS.ProcessEnv {
  const keep = [
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'TMPDIR',
    'HOME',
    'USERPROFILE',
    'LANG',
  ];
  return Object.fromEntries(keep.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
}

export async function extractInSandbox(bytes: Uint8Array, name: string, opts: SandboxOptions): Promise<ExtractResult> {
  // Running from TypeScript sources (unit and integration tests) there is no compiled child script.
  // The built worker always has it, so production reads go through the sandbox.
  if (!existsSync(CHILD)) return extractDocument(bytes, { ocr: opts.ocr }, 1, name);
  const timeoutMs = opts.timeoutMs ?? 5 * 60_000;
  mkdirSync(tessdataRoot(), { recursive: true }); // the reader may write only inside it, so it must exist
  return new Promise((resolve) => {
    const child = fork(CHILD, [], {
      execArgv: sandboxExecArgv(opts.memoryMb),
      serialization: 'advanced',
      // A bare environment: the reader never sees the database address, API keys or other secrets,
      // and nothing a parent process set (watch mode, test runners, loaders) leaks into it.
      env: sandboxEnv(),
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    let stderr = '';
    child.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-500)));
    let settled = false;
    const done = (r: ExtractResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.exitCode === null) child.kill('SIGKILL');
      resolve(r);
    };
    const timer = setTimeout(
      () =>
        done({
          ok: false,
          reason: 'damaged',
          message: `Reading took longer than ${Math.round(timeoutMs / 60_000)} minutes and was stopped`,
        }),
      timeoutMs,
    );
    child.on('message', (m: { result?: ExtractResult; error?: string }) => {
      if (!m || typeof m !== 'object' || !('result' in m || 'error' in m)) return; // not a reply from the reader
      done(
        m.result ?? {
          ok: false,
          reason: 'damaged',
          message: `The file could not be read: ${m.error ?? 'unknown error'}`,
        },
      );
    });
    child.on('exit', (code, signal) => {
      done({
        ok: false,
        reason: 'damaged',
        message: `The reader stopped (${signal ?? `exit ${code}`})${/heap out of memory/i.test(stderr) ? ': more than the memory limit' : ''}`,
      });
    });
    child.on('error', (e) =>
      done({ ok: false, reason: 'damaged', message: `The reader could not start: ${e.message}` }),
    );
    child.send({ bytes, ocr: opts.ocr, name });
  });
}
