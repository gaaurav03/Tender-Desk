import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { enterAsGuest, expectNoSidewaysScroll, firstTenderLink, PEOPLE, signInAs } from './helpers';

// U-02: screenshots of every screen at both sizes, for the README and for reviewing the layout by eye.
// Runs only when asked: `SHOTS=1 npm run e2e -- e2e/screenshots.spec.ts`, which also starts the worker. Pictures go
// to docs/screenshots/. Each is one screen, as a person sees it; the layout below the fold is checked by the tests.

const DIR = join(__dirname, '..', 'docs', 'screenshots');
test.skip(!process.env.SHOTS, 'Set SHOTS=1 to take screenshots');

async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await expectNoSidewaysScroll(page);
  const project = test.info().project.name;
  mkdirSync(DIR, { recursive: true });
  await page.screenshot({ path: join(DIR, `${project === 'mobile' ? 'mobile-' : ''}${name}.png`) });
}

test('U-02 public pages', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // D-031: wait for the fibre film, then photograph each step once its part of the film has settled.
  await expect(page.locator('html')).toHaveClass(/\bis-3d\b/, { timeout: 45_000 });
  await page.waitForTimeout(3000);
  for (const step of ['watch', 'read', 'score', 'alert']) {
    await page.locator(`[data-step="${step}"]`).evaluate((el) => {
      const film = document.getElementById('story')!;
      const rest = Number((el as HTMLElement).dataset.rest);
      window.scrollTo(0, film.offsetTop + rest * (film.offsetHeight - window.innerHeight));
    });
    await expect(page.locator('#story')).toHaveAttribute('data-active-step', step, { timeout: 30_000 });
    await page.waitForTimeout(5000);
    await shot(page, step === 'watch' ? 'landing' : `landing-${step}`);
  }
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in to Tender Desk' })).toBeVisible();
  await shot(page, 'login');
  await enterAsGuest(page);
  await page.goto('/no-such-page');
  await shot(page, 'not-found');
});

test('U-02 dashboard pages', async ({ page }) => {
  test.setTimeout(240_000);
  await signInAs(page, PEOPLE.admin);
  // Wait for the worker's heartbeat, then give its first source checks a moment, so the pictures show a running app.
  await expect
    .poll(async () => ((await (await page.request.get('/api/me')).json()) as { workerSeenAt?: string }).workerSeenAt, {
      timeout: 120_000,
    })
    .toBeTruthy();
  await page.waitForTimeout(20_000);
  for (const [path, name] of [
    ['/home', 'home'],
    ['/tenders', 'tenders'],
    ['/review', 'review'],
    ['/sources', 'sources'],
    ['/reports', 'reports'],
    ['/whatsapp', 'whatsapp'],
    ['/add', 'add'],
    ['/settings', 'settings'],
    ['/profile', 'profile'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, name);
  }
  await page.goto('/tenders');
  await firstTenderLink(page).click();
  await page.waitForURL(/\/tenders\/[0-9a-f-]{36}/);
  await expect(page.getByText('Closes', { exact: true }).first()).toBeVisible();
  await shot(page, 'tender');
});
