import { describe, expect, it } from 'vitest';
import { connectionOptions, sessionSettingsSql } from './index';

const URL_WITH_MODE = 'postgres://u:p@db.example.com:5432/app?sslmode=require&application_name=x';

describe('S-07 database connection settings', () => {
  it('without DATABASE_SSL the URL decides, as before', () => {
    expect(connectionOptions({ DATABASE_URL: URL_WITH_MODE })).toEqual({ connectionString: URL_WITH_MODE });
  });

  it('require encrypts without checking the certificate, and drops the URL sslmode so it cannot override', () => {
    const o = connectionOptions({ DATABASE_URL: URL_WITH_MODE, DATABASE_SSL: 'require' });
    expect(o.ssl).toEqual({ rejectUnauthorized: false });
    expect(o.connectionString).not.toMatch(/sslmode/);
    expect(o.connectionString).toMatch(/application_name=x/);
  });

  it('verify checks the certificate, against the given CA when there is one', () => {
    expect(connectionOptions({ DATABASE_URL: URL_WITH_MODE, DATABASE_SSL: 'verify' }).ssl).toEqual({
      rejectUnauthorized: true,
    });
    const pem = '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----';
    const o = connectionOptions({ DATABASE_URL: URL_WITH_MODE, DATABASE_SSL: 'verify', DATABASE_CA_CERT: pem });
    expect(o.ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  it('off turns TLS off even when the URL asks for it', () => {
    expect(connectionOptions({ DATABASE_URL: URL_WITH_MODE, DATABASE_SSL: 'off' }).ssl).toBe(false);
  });

  it('each connection gets a statement limit and an idle-in-transaction limit', () => {
    expect(sessionSettingsSql(30_000)).toBe(
      'set statement_timeout = 30000; set idle_in_transaction_session_timeout = 60000',
    );
  });
});
