import { describe, expect, it } from 'vitest';
import { fallbackMessage } from './api';

describe('U-06 errors without the API message are still written for people', () => {
  it('U-06 says what happened and what to do, never a bare status code', () => {
    for (const status of [400, 401, 403, 404, 409, 413, 418, 429, 500, 502, 503, 504]) {
      const text = fallbackMessage(status);
      expect(text, String(status)).not.toMatch(/\d{3}|request failed/i);
      expect(text.endsWith('.'), text).toBe(true);
    }
    expect(fallbackMessage(503)).toBe('The server is starting up or busy. Try again in a minute.');
  });
});
