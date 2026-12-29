/**
 * PRD §11: "Each numbered case needs at least one automated test that names it." docs/plan/edge-cases.md lists the
 * tests for each case; this test fails when a case is missing from it, when a listed file is gone, or when a listed
 * file has no test whose name carries the case's ID.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..', '..', '..');
const DOC = join(ROOT, 'docs', 'plan', 'edge-cases.md');
const ALL = Array.from({ length: 50 }, (_, i) => `EC-${String(i + 1).padStart(2, '0')}`);

/** EC-ID → the repository paths its row links to. */
function rows(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of readFileSync(DOC, 'utf8').split('\n')) {
    const m = line.match(/^\| (EC-\d{2}) \|.*\|(.*)\|$/);
    if (!m) continue;
    const links = [...m[2]!.matchAll(/\]\(\.\.\/\.\.\/([^)]+)\)/g)].map((l) => l[1]!);
    out.set(m[1]!, links);
  }
  return out;
}

/** True when the file has an `it(`, `test(` or `describe(` whose name contains the ID. */
function names(file: string, id: string): boolean {
  const src = readFileSync(join(ROOT, file), 'utf8');
  return new RegExp(`(?:it|test|describe)\\(\\s*['"\`][^'"\`]*\\b${id}\\b`).test(src);
}

describe('PRD §11 edge case coverage', () => {
  const table = rows();

  it('lists all 50 edge cases, each with at least one test file', () => {
    expect([...table.keys()]).toEqual(ALL);
    for (const id of ALL) expect(table.get(id), id).not.toHaveLength(0);
  });

  it('every listed file exists and has a test named after its edge case', () => {
    const missing: string[] = [];
    for (const [id, files] of table)
      for (const f of files) if (!existsSync(join(ROOT, f)) || !names(f, id)) missing.push(`${id} → ${f}`);
    expect(missing).toEqual([]);
  });
});
