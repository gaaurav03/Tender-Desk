import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Run through `npm run e2e`, which starts the app first (scripts/e2e.mjs). On Windows the installed Edge is used,
// so no browser is downloaded to the nearly full system drive; CI installs Playwright's Chromium.
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const channel = process.env.PW_CHANNEL ?? (process.platform === 'win32' && existsSync(EDGE) ? 'msedge' : undefined);
// The landing page's 3D scene (D-030) needs WebGL; headless browsers draw it in software.
const launchOptions = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

export default defineConfig({
  testDir: '.',
  outputDir: '../var/e2e-results',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { outputFolder: '../var/e2e-report', open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    channel,
    launchOptions,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel, launchOptions, viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        channel,
        launchOptions,
        viewport: { width: 375, height: 812 },
        isMobile: false,
      },
    },
  ],
});
