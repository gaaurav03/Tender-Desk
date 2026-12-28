import { describe, expect, it } from 'vitest';
import { demoSignIn, parseEnv, productionProblems } from './env';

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
