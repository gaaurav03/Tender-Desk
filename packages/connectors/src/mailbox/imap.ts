import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

/**
 * A small, read-only IMAP client (RFC 3501) for the alert mailbox (T-05). It signs in, opens the folder with EXAMINE
 * (read-only: nothing is marked read, moved or deleted), searches by date and fetches whole messages. That is all
 * the alert source needs, so no library is pulled in for it.
 */
export interface MailboxSettings {
  host: string;
  port: number;
  /** TLS from the first byte (port 993). Plain only for a local test server. */
  tls: boolean;
  user: string;
  pass: string;
  folder: string;
}

export interface MailMessage {
  uid: number;
  raw: Buffer;
}

export class MailboxError extends Error {}

/** One untagged response: its text, and the literals ({n} blocks) it carried, in order. */
interface Untagged {
  text: string;
  literals: Buffer[];
}

export class ImapReader {
  constructor(
    private s: MailboxSettings,
    private timeoutMs = 30_000,
  ) {}

  /** Messages that arrived on or after the day of `since`, newest last, at most `max`. */
  async fetchSince(since: Date, max = 200): Promise<MailMessage[]> {
    const conn = await Connection.open(this.s, this.timeoutMs);
    try {
      await conn.command(`LOGIN ${quote(this.s.user)} ${quote(this.s.pass)}`, 'The mailbox refused the sign-in');
      await conn.command(`EXAMINE ${quote(this.s.folder)}`, `The mailbox has no folder ${this.s.folder}`);
      const found = await conn.command(`UID SEARCH SINCE ${imapDate(since)}`);
      const uids = found
        .filter((u) => /^\* SEARCH\b/i.test(u.text))
        .flatMap((u) =>
          u.text
            .replace(/^\* SEARCH/i, '')
            .trim()
            .split(/\s+/),
        )
        .filter((x) => /^\d+$/.test(x))
        .map(Number)
        .sort((a, b) => a - b)
        .slice(-max);
      if (!uids.length) return [];
      const fetched = await conn.command(`UID FETCH ${uids.join(',')} (UID BODY.PEEK[])`);
      return fetched
        .filter((u) => /^\* \d+ FETCH/i.test(u.text) && u.literals.length)
        .map((u) => ({ uid: Number(/UID (\d+)/i.exec(u.text)?.[1] ?? 0), raw: u.literals[0]! }))
        .filter((m) => m.uid > 0);
    } finally {
      await conn.close();
    }
  }
}

/** A quoted IMAP string. Line breaks cannot be sent this way, and a password never needs them. */
function quote(s: string): string {
  if (/[\r\n]/.test(s)) throw new MailboxError('Mailbox settings cannot contain line breaks');
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** 30-Dec-2026, the date form SEARCH uses. */
export function imapDate(d: Date): string {
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${d.getUTCDate()}-${m}-${d.getUTCFullYear()}`;
}

class Connection {
  private buf = Buffer.alloc(0);
  private tag = 0;
  private waiting: ((line: string | Error) => void) | null = null;
  private lines: (string | Buffer)[] = [];
  private literalLeft = 0;
  private failed: Error | null = null;

  private constructor(private socket: Socket) {
    socket.on('data', (d: Buffer) => {
      this.buf = Buffer.concat([this.buf, d]);
      this.drain();
    });
    socket.on('error', (e: NodeJS.ErrnoException) =>
      this.fail(new MailboxError(`The mailbox is not answering (${e.code ?? e.name})`)),
    );
    socket.on('close', () => this.fail(new MailboxError('The mailbox closed the connection')));
  }

  static async open(s: MailboxSettings, timeoutMs: number): Promise<Connection> {
    const socket = s.tls
      ? tlsConnect({ host: s.host, port: s.port, servername: s.host })
      : netConnect({ host: s.host, port: s.port });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('timeout')));
    const c = new Connection(socket);
    const greeting = await c.nextLine();
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw new MailboxError('The mailbox did not greet as an IMAP server');
    return c;
  }

  /** Sends one command and returns its untagged responses. A NO or BAD answer becomes `refusal`. */
  async command(text: string, refusal = 'The mailbox refused a request'): Promise<Untagged[]> {
    const tag = `A${++this.tag}`;
    this.socket.write(`${tag} ${text}\r\n`);
    const out: Untagged[] = [];
    for (;;) {
      const item = await this.nextItem();
      if (item.text.startsWith(`${tag} `)) {
        if (/^\S+ OK/i.test(item.text)) return out;
        // The server's words may echo what was sent; only our own message is shown.
        throw new MailboxError(refusal);
      }
      if (item.text.startsWith('*')) out.push(item);
    }
  }

  /** Says goodbye and closes our side; the server closes its own. Forced shut if it has not within a second. */
  async close() {
    if (this.socket.destroyed) return;
    this.socket.end(`A${++this.tag} LOGOUT\r\n`);
    setTimeout(() => this.socket.destroy(), 1000).unref();
  }

  /** One response: a line, with any literals ({n} then n bytes) and the rest of the line after each. */
  private async nextItem(): Promise<Untagged> {
    let text = await this.nextLine();
    const literals: Buffer[] = [];
    let m: RegExpExecArray | null;
    while ((m = /\{(\d+)\}$/.exec(text))) {
      literals.push(await this.nextLiteral(Number(m[1])));
      text = text.slice(0, m.index) + `{${literals.length - 1}}` + (await this.nextLine());
    }
    return { text, literals };
  }

  private nextLine(): Promise<string> {
    return this.next().then((v) => {
      if (typeof v !== 'string') throw new MailboxError('The mailbox answered out of order');
      return v;
    });
  }

  private nextLiteral(n: number): Promise<Buffer> {
    this.literalLeft = n;
    this.drain();
    return this.next().then((v) => {
      if (!Buffer.isBuffer(v)) throw new MailboxError('The mailbox answered out of order');
      return v;
    });
  }

  private next(): Promise<string | Buffer> {
    if (this.lines.length) return Promise.resolve(this.lines.shift()!);
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      this.waiting = (v) => (v instanceof Error ? reject(v) : resolve(v));
    });
  }

  private push(v: string | Buffer) {
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w(v as string);
    } else this.lines.push(v);
  }

  /** Splits what has arrived into lines and literals, in the order the reader asked for them. */
  private drain() {
    for (;;) {
      if (this.literalLeft > 0) {
        if (this.buf.length < this.literalLeft) return;
        const lit = this.buf.subarray(0, this.literalLeft);
        this.buf = this.buf.subarray(this.literalLeft);
        this.literalLeft = 0;
        this.push(Buffer.from(lit));
        continue;
      }
      // A line that ends in {n} is followed by a literal: stop until the reader asks for it.
      if (this.lines.some((l) => typeof l === 'string' && /\{\d+\}$/.test(l))) return;
      const end = this.buf.indexOf('\r\n');
      if (end < 0) return;
      const line = this.buf.subarray(0, end).toString('utf8');
      this.buf = this.buf.subarray(end + 2);
      this.push(line);
      if (/\{\d+\}$/.test(line)) return;
    }
  }

  private fail(e: Error) {
    if (this.failed) return;
    this.failed = e;
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w(e);
    }
  }
}
