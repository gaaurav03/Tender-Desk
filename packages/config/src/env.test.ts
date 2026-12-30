import { describe, expect, it } from 'vitest';
import {
  adapterProblems,
  browserLink,
  databaseTls,
  demoSignIn,
  isPrivateHost,
  parseEnv,
  productionProblems,
} from './env';

const SECRET = 'a'.repeat(40);
const prod = (extra: Record<string, string> = {}) =>
  parseEnv({ NODE_ENV: 'production', SESSION_SECRET: SECRET, WEB_URL: 'https://tenders.example.com', ...extra });

describe('S-03 demo sign-in never reaches production', () => {
  it('is off in production even when DEMO_SIGN_IN=true', () => {
    expect(demoSignIn(prod({ DEMO_SIGN_IN: 'true' }))).toBe(false);
  });
  it('and production refuses to start with it set', () => {
    expect(productionProblems(prod({ DEMO_SIGN_IN: 'true' })).join(' ')).toMatch(/DEMO_SIGN_IN/);
  });
  it('is on in development unless turned off', () => {
    expect(demoSignIn(parseEnv({}))).toBe(true);
    expect(demoSignIn(parseEnv({ DEMO_SIGN_IN: 'false' }))).toBe(false);
  });
});

describe('S-10 production settings are checked before start', () => {
  it('a safe production setup has no problems', () => {
    expect(productionProblems(prod())).toEqual([]);
  });
  it('refuses the development session secret and short secrets', () => {
    expect(productionProblems(prod({ SESSION_SECRET: 'dev-only-session-secret-change-me' }))).toHaveLength(1);
    expect(productionProblems(prod({ SESSION_SECRET: 'sixteen-chars-ok' }))).toHaveLength(1);
  });
  it('needs both Google settings or neither', () => {
    expect(productionProblems(prod({ GOOGLE_CLIENT_ID: 'id' }))).toHaveLength(1);
    expect(productionProblems(prod({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' }))).toEqual([]);
  });
  it('reads an empty value as not set', () => {
    expect(prod({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' }).GOOGLE_CLIENT_ID).toBeUndefined();
  });
  it('checks nothing outside production', () => {
    expect(productionProblems(parseEnv({ DEMO_SIGN_IN: 'true' }))).toEqual([]);
  });
});

describe('C-10 sign-in on a server needs https', () => {
  it('refuses a plain-http WEB_URL in production, where sign-in cookies are https-only', () => {
    expect(productionProblems(prod({ WEB_URL: 'http://203.0.113.5' })).join(' ')).toMatch(/https/);
  });
});

describe('guest access', () => {
  it('is off unless set', () => {
    expect(parseEnv({}).GUEST_ACCESS).toBe(false);
    expect(parseEnv({ GUEST_ACCESS: 'true' }).GUEST_ACCESS).toBe(true);
  });
});

describe('S-07 a database on another network is reached over TLS', () => {
  const remote = 'postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
  it('production refuses a remote database without TLS', () => {
    expect(productionProblems(prod({ DATABASE_URL: remote })).join(' ')).toMatch(/DATABASE_SSL/);
    expect(productionProblems(prod({ DATABASE_URL: `${remote}?sslmode=prefer` })).join(' ')).toMatch(/DATABASE_SSL/);
    expect(productionProblems(prod({ DATABASE_URL: remote, DATABASE_SSL: 'off' })).join(' ')).toMatch(/DATABASE_SSL/);
  });
  it('accepts require or verify, from the setting or from the URL', () => {
    expect(productionProblems(prod({ DATABASE_URL: remote, DATABASE_SSL: 'require' }))).toEqual([]);
    expect(productionProblems(prod({ DATABASE_URL: remote, DATABASE_SSL: 'verify' }))).toEqual([]);
    expect(productionProblems(prod({ DATABASE_URL: `${remote}?sslmode=verify-full` }))).toEqual([]);
    // The hosted demo's Supabase URL ends this way (README): it must keep starting.
    expect(productionProblems(prod({ DATABASE_URL: `${remote}?sslmode=no-verify` }))).toEqual([]);
  });
  it('the setting wins over the URL', () => {
    expect(databaseTls({ DATABASE_URL: `${remote}?sslmode=require`, DATABASE_SSL: 'off' })).toBe('off');
  });
  it('a database on this machine or a private network needs no TLS', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]', 'db', '10.0.0.5', '172.20.1.1', '192.168.1.9']) {
      expect(isPrivateHost(`postgres://u:p@${host}:5432/x`), host).toBe(true);
    }
    for (const host of ['db.example.com', '8.8.8.8', '172.32.0.1', '[2600::1]']) {
      expect(isPrivateHost(`postgres://u:p@${host}:5432/x`), host).toBe(false);
    }
  });
});

describe('D-015 outside services are off by default and refuse to start half set up', () => {
  it('D-015 the defaults are the outbox, the local disk and no scanning: nothing to set up', () => {
    const e = parseEnv({});
    expect([e.EMAIL_MODE, e.FILE_STORE, e.VIRUS_SCAN]).toEqual(['outbox', 'local', 'off']);
    expect(adapterProblems(e)).toEqual([]);
  });
  it('T-04 SMTP needs a host and a sender, and the user and password together', () => {
    expect(adapterProblems(parseEnv({ EMAIL_MODE: 'smtp' }))).toEqual([
      'EMAIL_MODE is smtp but SMTP_HOST, SMTP_FROM not set.',
    ]);
    const half = parseEnv({ EMAIL_MODE: 'smtp', SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'a@b.c', SMTP_USER: 'u' });
    expect(adapterProblems(half)).toEqual(['Set both SMTP_USER and SMTP_PASS, or neither.']);
  });
  it('T-05 S3 needs its endpoint, bucket and keys, and https in production', () => {
    expect(adapterProblems(parseEnv({ FILE_STORE: 's3', S3_BUCKET: 'tenders' })).join(' ')).toBe(
      'FILE_STORE is s3 but S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY not set.',
    );
    const s3 = { FILE_STORE: 's3', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's' };
    expect(productionProblems(prod({ ...s3, S3_ENDPOINT: 'http://minio:9000' })).join(' ')).toMatch(
      /S3_ENDPOINT must be https/,
    );
  });
  it('T-05 ClamAV needs its host', () => {
    expect(adapterProblems(parseEnv({ VIRUS_SCAN: 'clamav' }))).toEqual([
      'VIRUS_SCAN is clamav but CLAMAV_HOST is not set.',
    ]);
    expect(adapterProblems(parseEnv({ VIRUS_SCAN: 'clamav', CLAMAV_HOST: 'clamav' }))).toEqual([]);
  });
});

describe('T-05 the alert mailbox and licensed feed settings', () => {
  it('T-05 a mailbox host needs its user and password; a feed needs its address and key together', () => {
    expect(adapterProblems(parseEnv({ MAILBOX_HOST: 'imap.example.com' }))).toEqual([
      'MAILBOX_HOST is set but MAILBOX_USER, MAILBOX_PASS not set.',
    ]);
    expect(adapterProblems(parseEnv({ FEED_URL: 'https://feed.example.com/v1/tenders' }))).toEqual([
      'Set both FEED_URL and FEED_API_KEY, or neither.',
    ]);
  });
  it('T-05 production: the feed over https and the mailbox over TLS', () => {
    const p = productionProblems(
      prod({
        FEED_URL: 'http://feed.example.com',
        FEED_API_KEY: 'k',
        MAILBOX_HOST: 'imap.example.com',
        MAILBOX_TLS: 'false',
      }),
    ).join(' ');
    expect(p).toMatch(/FEED_URL must be https/);
    expect(p).toMatch(/MAILBOX_TLS must be on/);
  });
});

describe("U-03 links shown to people never lead to the visitor's own machine", () => {
  const site = 'https://tenders.example.com';
  it('U-03 on a public site, a link to the sample portal inside the server is withheld', () => {
    expect(browserLink('http://localhost:4100/showbidDocument/1', site)).toBeNull();
    expect(browserLink('http://10.0.0.5/bid', site)).toBeNull();
    expect(browserLink('https://bidplus.gem.gov.in/showbidDocument/1', site)).toBe(
      'https://bidplus.gem.gov.in/showbidDocument/1',
    );
  });
  it('U-03 in development the same address works, so it is kept; only http(s) is ever a link', () => {
    expect(browserLink('http://localhost:4100/x', 'http://localhost:3000')).toBe('http://localhost:4100/x');
    expect(browserLink('javascript:alert(1)', site)).toBeNull();
    expect(browserLink(null, site)).toBeNull();
  });
  it('U-03 production refuses a WEB_URL that is this machine, since every message link is built from it', () => {
    expect(productionProblems(prod({ WEB_URL: 'https://localhost:3000' }))).toEqual([
      'WEB_URL must be the public address people open; links in messages are built from it.',
    ]);
    expect(productionProblems(prod({ WEB_URL: 'http://localhost:3000' }))).toEqual([
      'WEB_URL must be https in production.',
    ]);
  });
});
