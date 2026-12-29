/**
 * T-02: the messaging package. The WhatsApp Cloud API adapter (message shapes and how each failure is reported, which
 * decides retry or fallback), webhook signatures and parsing, and the alert text of PRD §9. The fallback to email
 * itself runs in the core package and is proved end to end by EC-48 (edge-changes.itest.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWebhookPayload,
  CloudApiWhatsApp,
  composeDigest,
  composeReminder,
  composeTenderAlert,
  parseWebhook,
  ProviderDownError,
  signWebhook,
  SimulatorWhatsApp,
  UncertainSendError,
  verifyWebhookSignature,
  type AlertView,
} from './index';

afterEach(() => vi.unstubAllGlobals());

/** Replaces fetch with one that records the request and answers as given. */
function stubFetch(answer: () => Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer();
  });
  return calls;
}
const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const sent = (calls: { init: RequestInit }[]) => JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;

describe('T-02 the WhatsApp Cloud API adapter', () => {
  const wa = new CloudApiWhatsApp('token-123', 'PHONE-1');

  it('T-02 sends plain text to the phone number, without the plus, with the token as a bearer', async () => {
    const calls = stubFetch(() => json(200, { messages: [{ id: 'wamid.1' }] }));
    expect(await wa.send({ to: '+919800000001', text: 'Hello' })).toEqual({ providerId: 'wamid.1' });
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v21.0/PHONE-1/messages');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer token-123');
    expect(sent(calls)).toEqual({
      messaging_product: 'whatsapp',
      to: '919800000001',
      type: 'text',
      text: { body: 'Hello' },
    });
  });

  it('PRD §9 up to three choices are reply buttons, cut to the 20 characters WhatsApp allows', async () => {
    const calls = stubFetch(() => json(200, { messages: [{ id: 'wamid.2' }] }));
    await wa.send({
      to: '+919800000001',
      text: 'New tender',
      buttons: [
        { id: 'int:1', title: 'Interested' },
        { id: 'nr:1', title: 'Not relevant to our company at all' },
      ],
    });
    const body = sent(calls) as { interactive: { type: string; action: { buttons: { reply: { title: string } }[] } } };
    expect(body.interactive.type).toBe('button');
    expect(body.interactive.action.buttons.map((b) => b.reply.title)).toEqual(['Interested', 'Not relevant to our ']);
  });

  it('PRD §9 more than three choices become a list of at most ten', async () => {
    const calls = stubFetch(() => json(200, { messages: [{ id: 'wamid.3' }] }));
    const buttons = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, title: `Choice ${i}` }));
    await wa.send({ to: '+919800000001', text: 'Why skip?', buttons });
    const body = sent(calls) as { interactive: { type: string; action: { sections: { rows: unknown[] }[] } } };
    expect(body.interactive.type).toBe('list');
    expect(body.interactive.action.sections[0]!.rows).toHaveLength(10);
  });

  it('PRD §9 outside the 24-hour window an approved template is sent with its parameters', async () => {
    const calls = stubFetch(() => json(200, { messages: [{ id: 'wamid.4' }] }));
    await wa.send({
      to: '+919800000001',
      text: '',
      template: { name: 'closing_reminder', language: 'en', params: ['Portal build', '2 days'] },
    });
    expect(sent(calls)).toMatchObject({
      type: 'template',
      template: {
        name: 'closing_reminder',
        language: { code: 'en' },
        components: [{ type: 'body', parameters: [{ text: 'Portal build' }, { text: '2 days' }] }],
      },
    });
  });

  it('PRD §9 a timeout is "maybe sent" (no blind resend); a 5xx or no connection is "provider down"', async () => {
    stubFetch(() => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
    await expect(wa.send({ to: '+91', text: 'x' })).rejects.toBeInstanceOf(UncertainSendError);
    stubFetch(() => Promise.reject(new TypeError('fetch failed')));
    await expect(wa.send({ to: '+91', text: 'x' })).rejects.toBeInstanceOf(ProviderDownError);
    stubFetch(() => json(503, {}));
    await expect(wa.send({ to: '+91', text: 'x' })).rejects.toBeInstanceOf(ProviderDownError);
  });

  it('T-02 a refusal (4xx) is a plain error with Meta\'s reason, not "provider down"', async () => {
    stubFetch(() => json(400, { error: { message: 'Recipient phone number not in allowed list' } }));
    const e = await wa.send({ to: '+91', text: 'x' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(ProviderDownError);
    expect(String(e)).toContain('Recipient phone number not in allowed list');
  });

  it('PRD §9 the simulator set to unavailable (a failure drill) fails like a provider outage', async () => {
    await expect(new SimulatorWhatsApp(async () => true).send({ to: '+91', text: 'x' })).rejects.toBeInstanceOf(
      ProviderDownError,
    );
    const ok = await new SimulatorWhatsApp(async () => false).send({ to: '+91', text: 'x' });
    expect(ok.providerId).toMatch(/^wamid\.SIM\./);
  });
});

describe('T-02 the webhook', () => {
  const secret = 'app-secret';
  const raw = Buffer.from(JSON.stringify(buildWebhookPayload({ from: '+919800000001', id: 'wamid.in', text: 'hi' })));

  it('PRD §9 accepts the body Meta signed, and refuses a changed body, another secret or no signature', () => {
    const sig = signWebhook(raw, secret);
    expect(verifyWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(Buffer.concat([raw, Buffer.from(' ')]), sig, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, signWebhook(raw, 'other'), secret)).toBe(false);
    expect(verifyWebhookSignature(raw, undefined, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, 'sha256=short', secret)).toBe(false);
  });

  it('T-02 reads text, button and list replies, the message replied to, and delivery statuses', () => {
    const events = [
      ...parseWebhook(buildWebhookPayload({ from: '+919800000001', id: 'a', text: 'yes' })),
      ...parseWebhook(buildWebhookPayload({ from: '919800000001', id: 'b', buttonId: 'int:T1', contextId: 'out.1' })),
      ...parseWebhook(buildWebhookPayload({ statusFor: 'out.1', status: 'delivered' })),
    ];
    expect(events).toMatchObject([
      { kind: 'message', from: '+919800000001', text: 'yes', buttonId: null },
      { kind: 'message', from: '+919800000001', buttonId: 'int:T1', contextId: 'out.1' },
      { kind: 'status', providerMessageId: 'out.1', status: 'delivered' },
    ]);
    const list = parseWebhook({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: '91',
                    id: 'c',
                    timestamp: '1',
                    type: 'interactive',
                    interactive: { list_reply: { id: 'skr:T1:too_small' } },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(list[0]).toMatchObject({ buttonId: 'skr:T1:too_small' });
  });

  it('T-02 an unknown shape or status gives no events instead of an error', () => {
    for (const body of [
      null,
      'text',
      42,
      {},
      { entry: 'x' },
      { entry: [{ changes: [{ value: { messages: [{}] } }] }] },
    ])
      expect(parseWebhook(body)).toEqual([]);
    expect(parseWebhook(buildWebhookPayload({ statusFor: 'x', status: 'deleted' }))).toEqual([]);
  });
});

describe('PRD §9 the alert text', () => {
  const alert: AlertView = {
    tenderId: 'T1',
    score: 82,
    title: 'Development of a citizen grievance portal',
    buyer: 'Municipal Corporation',
    office: 'IT Cell',
    valuePaise: null,
    valueTaxNote: null,
    depositPaise: 0,
    closingAt: new Date('2027-01-20T09:30:00Z'),
    closingTimeStated: true,
    eligibilityLabel: null,
    eligibilityNote: null,
    checks: ['On-site requirement not confirmed', 'Turnover not stated', 'A third check'],
    tenderNumber: 'GEM/2026/B/1',
    workType: 'custom_build',
    dashboardUrl: 'https://desk.example/tenders/T1',
    documentsPending: true,
  };

  it('PRD §9 an unknown value says "Not stated" and is never shown as zero', () => {
    const m = composeTenderAlert(alert);
    expect(m.text).toContain('*Value:* Not stated');
    expect(m.text).toContain('*Deposit:* Not required');
    expect(m.text).toContain('*Eligibility:* Not checked yet');
    expect(m.text).not.toMatch(/₹\s?0\b/);
  });

  it('PRD §9 the alert has the score, at most two checks, the link and the three choices', () => {
    const m = composeTenderAlert(alert);
    expect(m.title).toBe('New software tender · 82/100');
    expect(m.text.match(/\*Check:\*/g)).toHaveLength(2);
    expect(m.text).toContain('_Documents still being read_');
    expect(m.text.trim().endsWith('https://desk.example/tenders/T1')).toBe(true);
    expect(m.buttons!.map((b) => b.id)).toEqual(['int:T1', 'skip:T1', 'nr:T1']);
    expect(composeTenderAlert({ ...alert, label: 'Closing soon' }).title).toBe('Closing soon · 82/100');
  });

  it('EC-15 a moved closing date shows the old and the new date, and is urgent when it moved earlier', () => {
    const text = composeReminder({
      type: 'date_changed',
      urgent: true,
      title: 'Portal build',
      tenderNumber: 'GEM/1',
      closingAt: new Date('2027-01-10T09:30:00Z'),
      oldClosingAt: new Date('2027-01-20T09:30:00Z'),
      closingTimeStated: true,
      url: 'https://desk.example/tenders/T1',
      now: new Date('2027-01-01T00:00:00Z'),
    });
    expect(text.split('\n')[0]).toBe('*URGENT: closing date moved earlier*');
    expect(text).toContain('*Was:*');
    expect(text).toContain('*Now:*');
  });

  it('T-02 a digest lists fifteen tenders and points to the dashboard for the rest', () => {
    const items = Array.from({ length: 18 }, (_, i) => ({
      title: `Tender ${i + 1}`,
      score: 70,
      closingAt: new Date('2027-01-20T09:30:00Z'),
      eligibility: null,
      url: 'https://desk.example',
      workType: null,
    }));
    const text = composeDigest(items, 'morning');
    expect(text).toContain('18 tenders worth a look');
    expect(text).toContain('15. Tender 15');
    expect(text).not.toContain('16. Tender 16');
    expect(text).toContain('…and 3 more in the dashboard.');
  });
});
