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

  it.each([
    ['"consortium" 30,000 times', 'consortium '],
    ['"presence at" 30,000 times', 'presence at '],
    ['"remote" 30,000 times', 'remote '],
    ['"implemented 1" 30,000 times', 'implemented 1 '],
  ])('S-12 free-form text with %s and no full stop', async (_name, word) => {
    const text = `Eligibility. ${word.repeat(30_000)}`;
    const ms = await fast(() =>
      new DeterministicReader().readFreeForm({ sections: [{ heading: 'Terms', page: 1, text }] }, STARTER_RULES),
    );
    expect(ms).toBeLessThan(500);
  });

  it('still reads consortium, on-site and remote terms', async () => {
    const read = async (text: string) => {
      const r = await new DeterministicReader().readFreeForm(
        { sections: [{ heading: 'Terms', page: 3, text }] },
        STARTER_RULES,
      );
      return r.ok ? r.value.facts : [];
    };
    const value = async (text: string, field: string) => (await read(text)).find((f) => f.field === field)?.value;
    expect(await value('Consortium bids are not allowed.', 'consortium')).toBe('not_allowed');
    expect(await value('A consortium is not permitted for this bid.', 'consortium')).toBe('not_allowed');
    expect(await value('Consortium of up to two members is allowed.', 'consortium')).toBe('allowed');
    expect(await value('Presence at the Pune office is mandatory.', 'onsite')).toEqual({
      onsiteRequired: true,
      place: null,
    });
    expect(await value('Development work may be performed remotely.', 'onsite')).toEqual({
      onsiteRequired: false,
      place: null,
    });
    expect(
      await value(
        'The bidder must have completed at least two similar projects for a government department.',
        'similar_projects',
      ),
    ).toMatchObject({ count: 2 });
    expect(await value('Remote development is acceptable for this work.', 'onsite')).toEqual({
      onsiteRequired: false,
      place: null,
    });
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
