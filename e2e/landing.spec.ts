import { expect, test } from '@playwright/test';
import { expectNoSidewaysScroll, PEOPLE, signInAs, watchForErrors } from './helpers';

// U-01: the public landing page at /, and the dashboard at /home.

test('U-01 a visitor sees the landing page, not the sign-in page, and it leads to the demo', async ({ page }) => {
  const errors = watchForErrors(page);
  const r = await page.goto('/');
  expect(r?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Find the government software tenders worth bidding on.' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'How it works' })).toBeVisible();
  await expectNoSidewaysScroll(page);
  // Public: nothing about the team.
  const text = await page.locator('body').innerText();
  for (const name of Object.values(PEOPLE)) expect(text).not.toContain(name);
  await page.getByRole('link', { name: 'Try the demo' }).first().click();
  await page.waitForURL(/\/login/);
  expect(errors).toEqual([]);
});

test('U-01 someone signed in is offered the dashboard, which now lives at /home', async ({ page }) => {
  await signInAs(page, PEOPLE.reviewer);
  await page.goto('/');
  await page.getByRole('link', { name: 'Open the dashboard' }).first().click();
  await page.waitForURL(/\/home$/);
  await expect(page.getByRole('heading', { level: 1, name: /Good (morning|afternoon|evening)|Home/ })).toBeVisible();
});

test('U-01 the logo opens the landing page, from the dashboard and from the sign-in page', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Tender Desk' }).first().click();
  await page.waitForURL((u) => u.pathname === '/');
  await signInAs(page, PEOPLE.reviewer);
  await page.goto('/tenders');
  // The sidebar on a wide screen, the top bar on a phone: whichever logo is showing.
  await page
    .getByRole('link', { name: /^Tender Desk/ })
    .locator('visible=true')
    .first()
    .click();
  await page.waitForURL((u) => u.pathname === '/');
  await expect(page.getByRole('link', { name: 'Open the dashboard' }).first()).toBeVisible();
});

// D-030: the 3D story. The scene only illustrates the steps; the page must read the same without it.

test('D-030 the 3D scene draws and the four steps come in order as the page scrolls', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\bis-3d\b/, { timeout: 45_000 });
  const story = page.locator('#story');
  for (const step of ['watch', 'read', 'score', 'alert']) {
    await page.locator(`[data-step="${step}"]`).evaluate((el) => window.scrollTo(0, (el as HTMLElement).offsetTop));
    await expect(story).toHaveAttribute('data-active-step', step, { timeout: 30_000 });
  }
  // Scrolling back plays it in reverse.
  await page.locator('[data-step="read"]').evaluate((el) => window.scrollTo(0, (el as HTMLElement).offsetTop));
  await expect(story).toHaveAttribute('data-active-step', 'read', { timeout: 30_000 });
  await expectNoSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('D-030 without WebGL, or with reduced motion, the landing page reads the same without the scene', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : real.call(this, type as '2d', ...(rest as []));
    } as typeof real;
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\bno-3d\b/);
  await expect(page.locator('html')).toHaveAttribute('data-no3d', 'webgl');
  await expect(page.locator('.landing-stage')).toBeHidden();
  for (const name of [
    'Find the government software tenders worth bidding on.',
    'Every fact comes with its page and its words.',
    'A fit score out of 100, in plain arithmetic.',
    'Good matches reach your team on WhatsApp.',
  ]) {
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  await expect(page.getByText('An example alert. The tender is made up.')).toBeVisible();
  await expectNoSidewaysScroll(page);

  const calm = await page.context().newPage();
  await calm.emulateMedia({ reducedMotion: 'reduce' });
  await calm.goto('/');
  await expect(calm.locator('html')).toHaveAttribute('data-no3d', 'reduced-motion');
  await calm.close();
});
