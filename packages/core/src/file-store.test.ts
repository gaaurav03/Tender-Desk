import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalFileStore } from './infra';

mkdirSync(join(process.cwd(), 'var'), { recursive: true }); // absent on a fresh checkout
const base = mkdtempSync(join(process.cwd(), 'var', 'fs-test-'));
const store = new LocalFileStore(join(base, 'storage'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('S-12 the local file store never writes outside its folder', () => {
  it('stores and reads the keys the app makes, raw pages with an encoded keyword included', async () => {
    for (const key of ['uploads/abc123.pdf', 'raw/gem/2026-12-29/run-1-web%20portal-p1.html']) {
      await store.put(key, 'x');
      expect((await store.get(key)).toString()).toBe('x');
    }
  });

  it('S-12 refuses keys that leave the folder, including a sibling folder that shares its name', async () => {
    for (const key of ['../escape.txt', '../storage-old/x.pdf', '/etc/passwd', 'uploads/../../x', 'a\0b', 'C:\\x'])
      await expect(store.put(key, 'x'), key).rejects.toThrow('Invalid storage key');
  });
});
