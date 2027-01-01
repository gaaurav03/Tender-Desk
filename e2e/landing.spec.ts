import { expect, test, type Page } from '@playwright/test';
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
  await expect(
    page.getByRole('heading', { level: 2, name: 'From a portal listing to a decision, in four steps.' }),
  ).toBeVisible();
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

// D-031: the light-fibre film. It only acts the text out; the page must read the same without it.

/** Scrolls to where a step of the film rests: the film's top plus its share of the film's scroll length. */
async function scrollToStep(page: Page, step: string) {
  await page.locator(`[data-step="${step}"]`).evaluate((el) => {
    const film = document.getElementById('story')!;
    const rest = Number((el as HTMLElement).dataset.rest);
    window.scrollTo(0, film.offsetTop + rest * (film.offsetHeight - window.innerHeight));
  });
}

test('D-031 the fibre film draws and the four steps come in order as the page scrolls', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\bis-3d\b/, { timeout: 45_000 });
  const story = page.locator('#story');
  for (const step of ['watch', 'read', 'score', 'alert']) {
    await scrollToStep(page, step);
    await expect(story).toHaveAttribute('data-active-step', step, { timeout: 30_000 });
    // Only the step on screen is showing; the others are hidden, so their links cannot be clicked by mistake.
    await expect(page.locator(`[data-step="${step}"]`)).toHaveClass(/\bis-on\b/);
    await expect(page.locator('.film-block.is-on')).toHaveCount(1);
  }
  // The film ends on the dashboard, and its link leads to the demo.
  await expect(page.getByText('An example. The tenders are made up.')).toBeVisible();
  // Scrolling back plays it in reverse.
  await scrollToStep(page, 'read');
  await expect(story).toHaveAttribute('data-active-step', 'read', { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Every fact comes with its page and its words.' })).toBeVisible();
  // The blocks that have left are hidden once their words have slid away; the tilted dashboard with them.
  await expect(page.locator('[data-step="alert"]')).toBeHidden();
  await expectNoSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('D-031 without WebGL2, or with reduced motion, the landing page reads the same without the film', async ({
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
  await expect(page.locator('.film-canvas')).toBeHidden();
  for (const name of [
    'Find the government software tenders worth bidding on.',
    'Every fact comes with its page and its words.',
    'A fit score out of 100, in plain arithmetic.',
    'Good matches reach your team on WhatsApp.',
  ]) {
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  await expect(page.getByText('An example. The tenders are made up.')).toBeVisible();
  await expectNoSidewaysScroll(page);

  const calm = await page.context().newPage();
  await calm.emulateMedia({ reducedMotion: 'reduce' });
  await calm.goto('/');
  await expect(calm.locator('html')).toHaveAttribute('data-no3d', 'reduced-motion');
  await expect(calm.getByRole('heading', { name: 'Good matches reach your team on WhatsApp.' })).toBeVisible();
  await calm.close();
});
