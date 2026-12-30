import { connect } from 'node:net';

/** Virus scanning for uploads and downloaded documents (T-05, D-015). Off unless VIRUS_SCAN=clamav. */
export type ScanResult = { clean: true } | { clean: false; virus: string };

export interface VirusScanner {
  readonly name: string;
  scan(bytes: Uint8Array): Promise<ScanResult>;
}

/** The scanner could not give an answer: not running, too slow, or the file is over its size limit. */
export class ScannerUnavailableError extends Error {}

/** No scanning (the demo, and development without ClamAV). */
export class NoScanner implements VirusScanner {
  readonly name = 'off';
  async scan(): Promise<ScanResult> {
    return { clean: true };
  }
}

/**
 * clamd over TCP with the INSTREAM command: the file goes in chunks, each after its length as 4 bytes (big-endian),
 * and a zero length ends it. clamd answers "stream: OK" or "stream: <name> FOUND". Nothing is written to disk.
 */
export class ClamdScanner implements VirusScanner {
  readonly name = 'clamav';
  constructor(
    private host: string,
    private port: number,
    private timeoutMs = 60_000,
    private chunkBytes = 64 * 1024,
  ) {}

  scan(bytes: Uint8Array): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.host, port: this.port });
      const replies: Buffer[] = [];
      let done = false;
      const finish = (err: Error | null, result?: ScanResult) => {
        if (done) return;
        done = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(result!);
      };
      socket.setTimeout(this.timeoutMs, () => finish(new ScannerUnavailableError('The virus scanner timed out')));
      socket.on('error', (e: NodeJS.ErrnoException) =>
        finish(new ScannerUnavailableError(`The virus scanner is not answering (${e.code ?? e.name})`)),
      );
      socket.on('data', (d: Buffer) => {
        replies.push(d);
        // A reply ends with a zero byte (the "z" form of the command).
        if (d.includes(0)) finish(...parse(Buffer.concat(replies)));
      });
      socket.on('end', () => finish(...parse(Buffer.concat(replies))));
      socket.on('connect', async () => {
        try {
          await write(socket, Buffer.from('zINSTREAM\0'));
          for (let i = 0; i < bytes.length; i += this.chunkBytes) {
            const chunk = bytes.subarray(i, i + this.chunkBytes);
            const size = Buffer.alloc(4);
            size.writeUInt32BE(chunk.length);
            await write(socket, Buffer.concat([size, chunk]));
          }
          await write(socket, Buffer.alloc(4)); // zero length: end of the file
        } catch {
          // clamd closes early when a file is over its StreamMaxLength; its reply says so.
        }
      });
    });
  }
}

function write(socket: ReturnType<typeof connect>, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.destroyed) return reject(new Error('closed'));
    socket.write(data, (err) => (err ? reject(err) : resolve()));
  });
}

/** clamd's reply, as an answer or as the reason there is none. */
function parse(reply: Buffer): [Error | null, ScanResult?] {
  const text = reply.toString('utf8').replace(/\0/g, '').trim();
  if (/^stream: OK$/.test(text)) return [null, { clean: true }];
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found) return [null, { clean: false, virus: found[1]! }];
  if (/size limit exceeded/i.test(text))
    return [new ScannerUnavailableError('The file is over the virus scanner limit')];
  return [new ScannerUnavailableError(`The virus scanner gave no answer${text ? ` (${text.slice(0, 80)})` : ''}`)];
}
