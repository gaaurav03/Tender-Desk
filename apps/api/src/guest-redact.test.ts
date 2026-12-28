import { describe, expect, it } from 'vitest';
import { HIDDEN_NAME, hidePeople } from './guest-redact';

describe('D-013 a guest sees the work, not the people', () => {
  it('replaces person-name fields at any depth and leaves other names alone', () => {
    const out = hidePeople({
      tender: { assignee_name: 'Asha Rao', buyer: 'District Hospital' },
      documents: [{ file_name: 'boq.pdf', source_name: 'GeM' }],
      decisions: [{ user_name: 'Vikram Shah' }, { user_name: null }],
    });
    expect(out).toEqual({
      tender: { assignee_name: HIDDEN_NAME, buyer: 'District Hospital' },
      documents: [{ file_name: 'boq.pdf', source_name: 'GeM' }],
      decisions: [{ user_name: HIDDEN_NAME }, { user_name: null }],
    });
  });

  it('replaces team names inside text, longest first, whatever the case', () => {
    const out = hidePeople({ quote: 'Entered by asha rao; Asha checked it' }, ['Asha Rao', 'Asha']);
    expect(out.quote).toBe(`Entered by ${HIDDEN_NAME}; ${HIDDEN_NAME} checked it`);
  });

  it('treats names as text, not patterns', () => {
    expect(hidePeople({ a: 'Dr. (Mrs) K. Rao signed' }, ['Dr. (Mrs) K. Rao']).a).toBe(`${HIDDEN_NAME} signed`);
    expect(hidePeople({ a: 'Drx (Mrs) K. Rao' }, ['Dr. (Mrs) K. Rao']).a).toBe('Drx (Mrs) K. Rao');
  });
});
