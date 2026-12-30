import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { env } from '@tf/config';
import { PoliteClient } from '@tf/connectors';
import { buildSources, DRILL_SOURCE_ID, MANUAL_SOURCE_ID, sourceRows, sourcesWith } from './sources';

const ROOT = join(__dirname, '..', '..', '..');

describe('C-09 the source registry', () => {
  it('C-09 each connector carries the ID it is registered under, and has a row', () => {
    const http = new PoliteClient({ userAgent: 't', approvedHosts: [], allowPrivateHosts: true });
    const built = buildSources(env(), http);
    const rows = new Map(sourceRows(env()).map((r) => [r.id, r]));
    for (const [id, connector] of Object.entries(built)) {
      expect(connector.id).toBe(id);
      // A source that starts active is read from somewhere; one off until set up may have no address yet.
      if (rows.get(id)?.status === 'active') expect(rows.get(id)?.baseUrl).toBeTruthy();
      else expect(rows.get(id)).toBeDefined();
    }
    expect(rows.get(MANUAL_SOURCE_ID)?.type).toBe('manual');
    expect(built[DRILL_SOURCE_ID]).toBeDefined();
  });

  it('C-09 capabilities name only registered portals', () => {
    const ids = Object.keys(buildSources(env(), new PoliteClient({ userAgent: 't', approvedHosts: [] })));
    for (const cap of ['keywordSearch', 'quietAlarm', 'listsStartTime'] as const)
      for (const id of sourcesWith(cap)) expect(ids).toContain(id);
    expect(sourcesWith('keywordSearch').length).toBeGreaterThan(0);
  });

  it('C-09 no code outside the registry writes a source ID as a string', () => {
    // Where a source may be named: the registry, tests, the stand-in portals, and the migrations (SQL, not scanned).
    const allowed = (path: string) =>
      /\.(test|itest)\.tsx?$/.test(path) ||
      path === join('packages', 'core', 'src', 'sources.ts') ||
      path.startsWith(join('apps', 'fake-gem') + sep);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist' || name === '.next') continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx|mjs)$/.test(name)) files.push(path);
      }
    };
    for (const top of ['apps', 'packages', 'scripts']) walk(join(ROOT, top));
    // "manual" is left out: it is also a check type, a reminder type and a digest slot. The manual source is always
    // written MANUAL_SOURCE_ID.
    const ids = sourceRows(env())
      .map((r) => r.id)
      .filter((id) => id !== MANUAL_SOURCE_ID);
    const literal = new RegExp(`['"\`](${ids.join('|')})['"\`]`);
    const comment = /^\s*(\/\/|\*|\/\*)/;
    const found = files
      .map((f) => relative(ROOT, f))
      .filter((f) => !allowed(f))
      .flatMap((f) =>
        readFileSync(join(ROOT, f), 'utf8')
          .split('\n')
          .map((line, i) => ({ f, i, line }))
          .filter(({ line }) => literal.test(line) && !comment.test(line)),
      )
      .map(({ f, i, line }) => `${f}:${i + 1}: ${line.trim()}`);
    expect(found).toEqual([]);
  });
});

describe('T-05 the alert mailbox and the licensed feed', () => {
  const http = new PoliteClient({ userAgent: 't', approvedHosts: [], allowPrivateHosts: true });
  const rows = () => new Map(sourceRows(env()).map((r) => [r.id, r]));
  const streams = () => Object.values(buildSources(env(), http)).filter((s) => s.listing === 'stream');

  it('T-05 both start off; the mailbox is allowed (our own inbox), the feed waits for its licence', () => {
    const kinds = streams().map((s) => ({ id: s.id, row: rows().get(s.id)! }));
    expect(kinds).toHaveLength(2);
    for (const k of kinds) expect(k.row.status).toBe('disabled');
    expect(kinds.map((k) => k.row.review?.decision).sort()).toEqual(['allowed', 'pending']);
  });

  it('T-05 turned on without settings, each says what to set instead of reading anything', async () => {
    const messages = await Promise.all(
      streams().map((s) =>
        Promise.resolve()
          .then(() => s.fetchPage({ checkType: 'fast', page: 1 }))
          .then(
            () => '',
            (e: Error) => e.message,
          ),
      ),
    );
    expect(messages.sort()).toEqual([
      'The alert mailbox is not set up: set MAILBOX_HOST, MAILBOX_USER and MAILBOX_PASS.',
      'The licensed feed is not set up: set FEED_URL and FEED_API_KEY.',
    ]);
  });
});
