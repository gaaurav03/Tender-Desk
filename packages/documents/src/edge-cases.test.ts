import { describe, expect, it } from 'vitest';
import { freeFormSections, readGemFields } from './gem-fields';

const pages = (texts: string[]) => texts.map((text, i) => ({ page: i + 1, text, method: 'text' as const }));
const field = (facts: ReturnType<typeof readGemFields>, name: string) => facts.find((f) => f.field === name);

describe('EC-28 a 500-page document', () => {
  const filler = (n: number) => `Technical drawing reference ${n}. Quantities and makes as per the drawing.`;
  const texts = Array.from({ length: 500 }, (_, i) => filler(i + 1));
  texts[236] = 'Scope of Work\nDevelopment of a web portal for licence applications with a mobile app.';
  texts[411] = 'Eligibility Criteria\nThe bidder shall have completed three similar projects.';
  texts[479] = 'Bid Details\nBid End Date/Time: 05-01-2027 15:00:00';

  it('EC-28 reads text from every page, so a field on page 480 is found', () => {
    const closing = field(readGemFields(pages(texts)), 'closing_at')!;
    expect(closing.page).toBe(480);
    expect(closing.value).not.toBeNull();
  });

  it('EC-28 a section ends where the next part of the document starts', () => {
    const doc = [...texts];
    doc[237] = 'Annexure II\nBill of material for the server room.';
    const scope = freeFormSections(pages(doc)).filter((s) => s.heading === 'Scope of Work');
    expect(scope.map((s) => s.page)).toEqual([237]);
  });

  it('EC-28 sends only the sections under known headings to the AI reader, not 500 pages', () => {
    const sections = freeFormSections(pages(texts));
    const headings = [...new Set(sections.map((s) => s.heading))];
    expect(headings).toEqual(['Scope of Work', 'Eligibility Criteria']);
    expect(sections[0]!.page).toBe(237);
    // With no new part marked, each section stops 8 pages after its heading.
    expect(Math.max(...sections.map((s) => s.page))).toBe(412 + 7);
    const sent = sections.reduce((n, s) => n + s.text.length, 0);
    const all = texts.reduce((n, t) => n + t.length, 0);
    expect(sent / all).toBeLessThan(0.05);
  });
});
