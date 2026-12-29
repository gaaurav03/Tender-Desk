import { describe, expect, it } from 'vitest';
import { STARTER_RULES } from '@tf/config';
import { DeterministicReader } from './ai-reader';
import { readGemFields } from './gem-fields';

/** A document is hostile input: a line built to make a regex backtrack must still be read in linear time. */
const fast = async (fn: () => unknown) => {
  const start = performance.now();
  await fn();
  return performance.now() - start;
};
const page = (text: string) => [{ page: 1, text, method: 'text' as const }];

describe('S-12 document readers stay fast on hostile text (CodeQL polynomial-redos)', () => {
  it('S-12 a closing date followed by 100,000 open brackets', async () => {
    const ms = await fast(() => readGemFields(page(`Bid End Date/Time: 05-01-2027 15:00:00 ${'('.repeat(100_000)}`)));
    expect(ms).toBeLessThan(500);
  });

  it('S-12 a contract period of 100,000 digits and spaces with no "Year"', async () => {
    const ms = await fast(() => readGemFields(page(`Contract Period: ${'1 '.repeat(50_000)}${'9'.repeat(50_000)}`)));
    expect(ms).toBeLessThan(500);
  });

  it('S-12 free-form text with 200,000 spaces and no line break', async () => {
    const text = `Scope of work.${' '.repeat(200_000)}x`;
    const ms = await fast(() =>
      new DeterministicReader().readFreeForm({ sections: [{ heading: 'Scope', page: 1, text }] }, STARTER_RULES),
    );
    expect(ms).toBeLessThan(500);
  });

  it('still reads the ordinary forms: a date with a note, and a period in years or months', () => {
    const facts = readGemFields(page('Bid End Date/Time: 05-01-2027 15:00:00 (IST)\nContract Period: 2 Year(s)\n'));
    const closing = facts.find((f) => f.field === 'closing_at');
    const period = facts.find((f) => f.field === 'contract_period');
    expect(closing?.display ?? closing?.value).toBeTruthy();
    expect(period?.value).toBe(24);
    expect(readGemFields(page('Contract Period: 18 Months\n')).find((f) => f.field === 'contract_period')?.value).toBe(
      18,
    );
  });
});
