import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProviderDownError } from './index';
import { SmtpEmail, smtpError } from './smtp';

// T-04 / D-015: email over SMTP, against a local SMTP server standing in for a mail service.

interface Received {
  from: string;
  to: string[];
  raw: string;
  user?: string;
}

function standIn(opts: { refuse?: number } = {}) {
  const received: Received[] = [];
  const server = new SMTPServer({
    secure: false,
    disabledCommands: ['STARTTLS'],
    authOptional: true,
    logger: false,
    onAuth(auth, _session, cb) {
      if (auth.username === 'alerts' && auth.password === 'right-password') return cb(null, { user: 'alerts' });
      return cb(new Error('Invalid username or password'));
    },
    onRcptTo(address, _session, cb) {
      if (opts.refuse) {
        const err = new Error(opts.refuse >= 500 ? 'No such user' : 'Try again later') as Error & {
          responseCode: number;
        };
        err.responseCode = opts.refuse;
        return cb(err);
      }
      if (address.address.endsWith('@nowhere.invalid')) {
        const err = new Error('No such user') as Error & { responseCode: number };
        err.responseCode = 550;
        return cb(err);
      }
      cb();
    },
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (d: Buffer) => (raw += d.toString()));
      stream.on('end', () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
          to: session.envelope.rcptTo.map((r) => r.address),
          raw,
          user: session.user as string | undefined,
        });
        cb();
      });
    },
  });
  return { server, received };
}

async function listen(s: SMTPServer): Promise<number> {
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return ((s as unknown as { server: { address(): AddressInfo } }).server.address() as AddressInfo).port;
}

const settings = (port: number, extra: Partial<ConstructorParameters<typeof SmtpEmail>[0]> = {}) => ({
  host: '127.0.0.1',
  port,
  secure: false,
  from: 'Tender Desk <alerts@example.com>',
  allowPlainText: true,
  ...extra,
});

describe('T-04 email over SMTP', () => {
  const ok = standIn();
  const busy = standIn({ refuse: 451 });
  let port = 0;
  let busyPort = 0;
  beforeAll(async () => {
    port = await listen(ok.server);
    busyPort = await listen(busy.server);
  });
  afterAll(async () => {
    await new Promise<void>((r) => ok.server.close(() => r()));
    await new Promise<void>((r) => busy.server.close(() => r()));
  });

  it('T-04 sends the alert with the sign-in, sender, subject and text', async () => {
    const email = new SmtpEmail(settings(port, { user: 'alerts', pass: 'right-password' }));
    const { providerId } = await email.send({
      to: 'asha@example.com',
      subject: 'New tender: Development of grievance portal',
      text: 'Score 78/100. Closes 20 Aug 2030, 16:30.\nhttps://tenders.example.com/tenders/abc',
    });
    expect(email.mode).toBe('smtp');
    expect(providerId).toMatch(/^email\.smtp\.<.+>$/);
    const got = ok.received.at(-1)!;
    expect(got).toMatchObject({ from: 'alerts@example.com', to: ['asha@example.com'], user: 'alerts' });
    expect(got.raw).toContain('Subject: New tender: Development of grievance portal');
    expect(got.raw).toContain('Score 78/100');
  });

  it('T-04 a wrong password is a failure for people, without the password', async () => {
    const email = new SmtpEmail(settings(port, { user: 'alerts', pass: 'wrong-password' }));
    const err = await email.send({ to: 'asha@example.com', subject: 's', text: 't' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ProviderDownError);
    expect((err as Error).message).toBe('The mail server refused the sign-in. Check SMTP_USER and SMTP_PASS.');
    expect((err as Error).message).not.toContain('wrong-password');
  });

  it('T-04 an address that does not exist is not retried; a busy server is', async () => {
    const bad = await new SmtpEmail(settings(port))
      .send({ to: 'ghost@nowhere.invalid', subject: 's', text: 't' })
      .catch((e: Error) => e);
    expect(bad).not.toBeInstanceOf(ProviderDownError);
    expect((bad as Error).message).toBe('The mail server refused the message (550)');

    const later = await new SmtpEmail(settings(busyPort))
      .send({ to: 'asha@example.com', subject: 's', text: 't' })
      .catch((e: Error) => e);
    expect(later).toBeInstanceOf(ProviderDownError);
  });

  it('T-04 a server that is not running is retried later', async () => {
    const err = await new SmtpEmail(settings(1)).send({ to: 'a@example.com', subject: 's', text: 't' }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderDownError);
    expect(smtpError(Object.assign(new Error('x'), { code: 'ETIMEDOUT' }))).toBeInstanceOf(ProviderDownError);
  });

  it('T-04 without the test-only switch, a server that cannot encrypt is refused', async () => {
    const strict = new SmtpEmail({ ...settings(port), allowPlainText: false });
    const err = await strict.send({ to: 'asha@example.com', subject: 's', text: 't' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(ok.received.filter((r) => r.raw.includes('Subject: s')).length).toBe(0);
  });
});
