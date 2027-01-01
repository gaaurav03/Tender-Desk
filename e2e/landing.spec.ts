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
  await page.getByRole('link', { name: 'Try the demo' }).click();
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
