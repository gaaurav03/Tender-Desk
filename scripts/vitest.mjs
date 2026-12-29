// Starts Vitest from the folder's real spelling. On Windows a terminal can report the drive in lower case
// (d:\...), and Vitest then loads its own modules under two spellings of one path: every test file fails with
// "Vitest failed to find the runner" or "Cannot read properties of undefined (reading 'config')".
// Usage: node scripts/vitest.mjs <vitest arguments>
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const root = realpathSync.native(process.cwd());
const pkg = createRequire(join(root, 'package.json')).resolve('vitest/package.json');
const cli = join(realpathSync.native(dirname(pkg)), 'vitest.mjs');
const run = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
process.exit(run.status ?? 1);
