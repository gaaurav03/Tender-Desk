import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ClamdScanner, NoScanner, ScannerUnavailableError } from './clamav';

// T-05 / D-015: virus scanning through clamd's INSTREAM command, against a local stand-in that speaks the same
// protocol. The EICAR test file is the industry's harmless "virus" for checking scanners; it is put together at run
// time so the antivirus on a developer's machine does not quarantine this file.
const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS', '-TEST-FILE!$H+H*'].join('');

/** A stand-in clamd: reads INSTREAM chunks, answers like clamd does. */
function standIn(opts: { maxBytes?: number; silent?: boolean } = {}) {
  let received = 0;
  const server = createServer((socket: Socket) => {
    let buf = Buffer.alloc(0);
    let started = false;
    const file: Buffer[] = [];
    socket.on('data', (d: Buffer) => {
      if (opts.silent) return;
      buf = Buffer.concat([buf, d]);
      if (!started) {
        if (buf.length < 10) return;
        if (buf.subarray(0, 10).toString() !== 'zINSTREAM\0') return void socket.end('UNKNOWN COMMAND\0');
        started = true;
        buf = buf.subarray(10);
      }
      while (buf.length >= 4) {
        const n = buf.readUInt32BE(0);
        if (n === 0) {
          const body = Buffer.concat(file).toString('latin1');
          received = Buffer.concat(file).length;
          return void socket.end(body.includes(EICAR) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
        }
        if (buf.length < 4 + n) return;
        file.push(buf.subarray(4, 4 + n));
        buf = buf.subarray(4 + n);
        if (opts.maxBytes && Buffer.concat(file).length > opts.maxBytes)
          return void socket.end('INSTREAM size limit exceeded. ERROR\0');
      }
    });
  });
  return { server, received: () => received };
}

async function listen(s: Server): Promise<number> {
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
}

describe('T-05 virus scanning with ClamAV', () => {
  const normal = standIn();
  const limited = standIn({ maxBytes: 1000 });
  const silent = standIn({ silent: true });
  let port = 0;
  let limitedPort = 0;
  let silentPort = 0;
  beforeAll(async () => {
    port = await listen(normal.server);
    limitedPort = await listen(limited.server);
    silentPort = await listen(silent.server);
  });
  afterAll(() => {
    for (const s of [normal, limited, silent]) s.server.close();
  });

  it('T-05 a clean file is clean, sent whole in several chunks', async () => {
    const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
    await expect(new ClamdScanner('127.0.0.1', port, 5_000, 64 * 1024).scan(bytes)).resolves.toEqual({ clean: true });
    expect(normal.received()).toBe(200_000);
  });

  it('T-05 the EICAR test file is found and named', async () => {
    const bytes = Buffer.from(`%PDF-1.4\n${EICAR}\n`);
    await expect(new ClamdScanner('127.0.0.1', port).scan(bytes)).resolves.toEqual({
      clean: false,
      virus: 'Eicar-Test-Signature',
    });
  });

  it('T-05 no answer is never "clean": not running, too slow, or over the size limit', async () => {
    await expect(new ClamdScanner('127.0.0.1', 1).scan(Buffer.from('x'))).rejects.toBeInstanceOf(
      ScannerUnavailableError,
    );
    await expect(new ClamdScanner('127.0.0.1', silentPort, 300).scan(Buffer.from('x'))).rejects.toThrow('timed out');
    await expect(new ClamdScanner('127.0.0.1', limitedPort).scan(new Uint8Array(5_000))).rejects.toThrow(
      'over the virus scanner limit',
    );
  });

  it('T-05 with scanning off, every file passes (the demo)', async () => {
    await expect(new NoScanner().scan()).resolves.toEqual({ clean: true });
  });
});
