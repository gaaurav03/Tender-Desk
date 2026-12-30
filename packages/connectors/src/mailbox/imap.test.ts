import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ImapReader, imapDate, MailboxError } from './imap';

// T-05: the read-only IMAP client against a local stand-in IMAP server (RFC 3501 responses, literals and all).

const MESSAGES = [
  { uid: 101, date: new Date('2026-12-27T10:00:00Z'), raw: readFileSync(join(__dirname, 'samples', 'cppp-alert.eml')) },
  { uid: 102, date: new Date('2026-12-29T04:45:00Z'), raw: readFileSync(join(__dirname, 'samples', 'gem-alert.eml')) },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Writes in small pieces, as a real network may deliver them. */
function dribble(socket: Socket, data: Buffer) {
  for (let i = 0; i < data.length; i += 97) socket.write(data.subarray(i, i + 97));
}

function standIn() {
  const commands: string[] = [];
  const server: Server = createServer((socket) => {
    socket.on('error', () => {}); // a client that leaves early is not the stand-in's problem
    socket.write('* OK [CAPABILITY IMAP4rev1] stand-in ready\r\n');
    let buf = '';
    socket.on('data', (d: Buffer) => {
      buf += d.toString('latin1');
      let end: number;
      while ((end = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, end);
        buf = buf.slice(end + 2);
        const [tag, ...rest] = line.split(' ');
        const cmd = rest.join(' ');
        commands.push(cmd);
        if (/^LOGIN /i.test(cmd)) {
          socket.write(
            cmd === 'LOGIN "alerts@example.com" "pa\\"ss\\\\word"'
              ? `${tag} OK LOGIN completed\r\n`
              : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials for ${cmd}\r\n`,
          );
        } else if (/^EXAMINE /i.test(cmd)) {
          socket.write(
            cmd === 'EXAMINE "INBOX"'
              ? `* ${MESSAGES.length} EXISTS\r\n${tag} OK [READ-ONLY] EXAMINE completed\r\n`
              : `${tag} NO Mailbox does not exist\r\n`,
          );
        } else if (/^UID SEARCH SINCE /i.test(cmd)) {
          const [d, mon, y] = cmd.split(' ').pop()!.split('-');
          const since = Date.UTC(Number(y), MONTHS.indexOf(mon!), Number(d));
          const uids = MESSAGES.filter((m) => m.date.getTime() >= since).map((m) => m.uid);
          socket.write(`* SEARCH${uids.map((u) => ` ${u}`).join('')}\r\n${tag} OK SEARCH completed\r\n`);
        } else if (/^UID FETCH /i.test(cmd)) {
          const wanted = cmd.split(' ')[2]!.split(',').map(Number);
          const parts: Buffer[] = [];
          MESSAGES.forEach((m, i) => {
            if (!wanted.includes(m.uid)) return;
            parts.push(
              Buffer.from(`* ${i + 1} FETCH (UID ${m.uid} BODY[] {${m.raw.length}}\r\n`),
              m.raw,
              Buffer.from(')\r\n'),
            );
          });
          parts.push(Buffer.from(`${tag} OK FETCH completed\r\n`));
          dribble(socket, Buffer.concat(parts));
        } else if (/^LOGOUT/i.test(cmd)) {
          socket.end(`* BYE\r\n${tag} OK LOGOUT completed\r\n`);
        } else socket.write(`${tag} BAD Unknown command\r\n`);
      }
    });
  });
  return { server, commands };
}

describe('T-05 reading the alert mailbox over IMAP', () => {
  const imap = standIn();
  let port = 0;
  beforeAll(async () => {
    await new Promise<void>((r) => imap.server.listen(0, '127.0.0.1', r));
    port = (imap.server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => imap.server.close(() => r())));
  const reader = (over: Partial<ConstructorParameters<typeof ImapReader>[0]> = {}) =>
    new ImapReader({
      host: '127.0.0.1',
      port,
      tls: false,
      user: 'alerts@example.com',
      pass: 'pa"ss\\word',
      folder: 'INBOX',
      ...over,
    });

  it('T-05 fetches the messages since a date, whole, with a password that needs quoting', async () => {
    const got = await reader().fetchSince(new Date('2026-12-28T00:00:00Z'));
    expect(got.map((m) => m.uid)).toEqual([102]);
    expect(got[0]!.raw.equals(MESSAGES[1]!.raw)).toBe(true);
    const all = await reader().fetchSince(new Date('2026-12-01T00:00:00Z'));
    expect(all.map((m) => m.uid)).toEqual([101, 102]);
  });

  it('T-05 is read-only: EXAMINE and BODY.PEEK, never SELECT, STORE, EXPUNGE or a plain BODY[] fetch', () => {
    const verbs = imap.commands.map((c) => c.split(' ')[0]!.toUpperCase());
    expect(verbs).not.toContain('SELECT');
    expect(verbs).not.toContain('STORE');
    expect(verbs).not.toContain('EXPUNGE');
    expect(imap.commands.filter((c) => c.startsWith('UID FETCH')).every((c) => c.includes('BODY.PEEK[]'))).toBe(true);
  });

  it('T-05 a wrong password is our message, without the password or the server reply that echoes it', async () => {
    const err = await reader({ pass: 'wrong-pass' })
      .fetchSince(new Date())
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(MailboxError);
    expect((err as Error).message).toBe('The mailbox refused the sign-in');
  });

  it('T-05 a missing folder and a server that is not running say so', async () => {
    await expect(reader({ folder: 'Alerts' }).fetchSince(new Date())).rejects.toThrow('has no folder Alerts');
    await expect(reader({ port: 1 }).fetchSince(new Date())).rejects.toThrow('not answering');
  });

  it('T-05 nothing found means no fetch at all', async () => {
    const before = imap.commands.length;
    expect(await reader().fetchSince(new Date('2027-06-01T00:00:00Z'))).toEqual([]);
    expect(imap.commands.slice(before).some((c) => c.startsWith('UID FETCH'))).toBe(false);
  });

  it('T-05 settings with a line break are refused before anything is sent', async () => {
    await expect(reader({ pass: 'a\r\nA2 DELETE INBOX' }).fetchSince(new Date())).rejects.toThrow('line breaks');
    expect(imap.commands.some((c) => c.includes('DELETE'))).toBe(false);
  });

  it('T-05 dates are written the way SEARCH expects', () => {
    expect(imapDate(new Date('2026-12-05T00:00:00Z'))).toBe('5-Dec-2026');
  });
});
