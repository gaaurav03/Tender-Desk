import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    // The dashboard's pages are checked in the browser; its plain helpers in src/lib have unit tests.
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/web/src/app/**', 'apps/web/src/components/**'],
    environment: 'node',
  },
});
