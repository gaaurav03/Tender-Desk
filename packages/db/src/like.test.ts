import { describe, expect, it } from 'vitest';
import { escapeLike, likeContains } from './like';

describe('C-08 search text is matched literally', () => {
  it('C-08 escapes the LIKE wildcards and the escape character', () => {
    expect(escapeLike('100%')).toBe('100\\%');
    expect(escapeLike('e_office')).toBe('e\\_office');
    expect(escapeLike('a\\b')).toBe('a\\\\b');
    expect(likeContains('50% advance')).toBe('%50\\% advance%');
  });

  it('leaves ordinary text alone', () => {
    expect(likeContains('Web portal')).toBe('%Web portal%');
  });
});
