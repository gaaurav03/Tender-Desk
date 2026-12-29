import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesConfig } from '@tf/domain';
import { ClaudeReader, FREE_FORM_MAX_TOKENS } from './claude-reader';

/** A stand-in for the Messages API: answers each request with the next canned reply and keeps what it was sent. */
let server: Server;
let base = '';
let reply: { status?: number; stop_reason?: string; text: string } = { text: '' };
let lastBody: Record<string, unknown> = {};

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      lastBody = JSON.parse(raw || '{}');
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          reply.status && reply.status >= 400
            ? { type: 'error', error: { type: 'api_error', message: 'overloaded' } }
            : {
                id: 'msg_test',
                type: 'message',
                role: 'assistant',
                model: 'test-model',
                content: [{ type: 'text', text: reply.text }],
                stop_reason: reply.stop_reason ?? 'end_turn',
                stop_sequence: null,
                usage: { input_tokens: 1000, output_tokens: 500 },
              },
        ),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

let prices = { input: 25_000, output: 125_000 };
beforeEach(() => {
  prices = { input: 25_000, output: 125_000 };
});
const reader = () =>
  new ClaudeReader('test-key', 'test-model', async () => prices, undefined, { baseURL: base, maxRetries: 0 });
const sections = [{ heading: 'Scope of work', page: 2, text: 'The bidder shall develop a web portal.' }];
const rules = {} as RulesConfig; // the Claude adapter reads documents without the matching rules
const read = () => reader().readFreeForm({ sections }, rules);

const good = {
  workType: { workType: 'custom_build', confidence: 0.9, reason: 'Develop a web portal' },
  facts: [
    {
      field: 'scope_summary',
      value: 'Develop a web portal',
      display: 'Develop a web portal',
      page: 2,
      quote: 'The bidder shall develop a web portal.',
    },
    {
      field: 'similar_projects',
      value: { count: 3, minValueText: '50 lakh' },
      display: '3 similar projects of 50 lakh',
      page: 2,
      quote: 'Three similar projects of at least 50 lakh each.',
    },
  ],
};

describe('C-03 the Claude adapter accepts only answers that match the schema', () => {
  it('C-03 asks for the schema and reads a matching answer; money comes back as text and is parsed by code', async () => {
    reply = { text: JSON.stringify(good) };
    const r = await read();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.workType).toMatchObject({ workType: 'custom_build', confidence: 0.9, method: 'document' });
    expect(r.value.facts.map((f) => f.field)).toEqual(['scope_summary', 'similar_projects']);
    expect(r.value.facts[1]!.value).toEqual({ count: 3, minValuePaise: 50 * 100_000 * 100 });
    expect(r.value.facts.every((f) => f.method === 'ai')).toBe(true);

    const format = (lastBody.output_config as { format: { type: string; schema: object } }).format;
    expect(format.type).toBe('json_schema');
    expect(JSON.stringify(format.schema)).toContain('scope_summary');
    expect(lastBody.max_tokens).toBe(FREE_FORM_MAX_TOKENS);
  });

  it.each([
    ['a field the code reads (dates and money are never taken from the AI)', { field: 'estimated_value', value: 1 }],
    ['a confidence of 7', null],
    ['a value of the wrong type for its field', { field: 'onsite', value: 'yes' }],
    ['a fact without a quote', { field: 'payment_terms', value: 'Monthly', quote: '' }],
  ])('C-03 refuses %s, and still records the tokens it cost', async (_name, badFact) => {
    const answer = structuredClone(good) as { workType: { confidence: number }; facts: object[] };
    if (badFact) answer.facts.push({ display: 'x', page: 2, quote: 'A quote.', ...badFact });
    else answer.workType.confidence = 7;
    reply = { text: JSON.stringify(answer) };
    const r = await read();
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/does not match the schema/);
    expect(r.usage).toEqual({ inputTokens: 1000, outputTokens: 500, costPaise: 88 });
  });

  it.each(['max_tokens', 'refusal', 'schema_enforcement_failed'])(
    'C-03 refuses an answer that stopped with %s',
    async (stop) => {
      reply = { stop_reason: stop, text: JSON.stringify(good).slice(0, 40) };
      const r = await read();
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe(`Answer not usable: ${stop}`);
    },
  );

  it('C-03 refuses text that is not JSON', async () => {
    reply = { text: 'Here are the facts you asked for.' };
    const r = await read();
    expect(r.ok).toBe(false);
  });

  it('C-03 reports a provider error instead of throwing', async () => {
    reply = { status: 529, text: '' };
    const r = await read();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^Provider error/);
  });
});

describe('C-04 C-02 cost follows the prices in Settings', () => {
  it('C-04 prices are read on every call, so a change in Settings applies at once', async () => {
    reply = { text: JSON.stringify(good) };
    const first = await read();
    prices = { input: 50_000, output: 250_000 };
    const second = await read();
    expect(first.usage.costPaise).toBe(88); // (1000 x 25,000 + 500 x 125,000) / 1,000,000, rounded up
    expect(second.usage.costPaise).toBe(175);
  });

  it('C-02 the worst case covers the whole output allowance, and counts Indian scripts at a token a character', async () => {
    const english = await reader().worstCaseCostPaise('a'.repeat(10_000));
    const hindi = await reader().worstCaseCostPaise('क'.repeat(10_000));
    expect(english).toBe(Math.ceil(((5_000 + 2_000) * 25_000 + FREE_FORM_MAX_TOKENS * 125_000) / 1_000_000));
    expect(hindi).toBe(Math.ceil(((10_000 + 2_000) * 25_000 + FREE_FORM_MAX_TOKENS * 125_000) / 1_000_000));
  });
});
