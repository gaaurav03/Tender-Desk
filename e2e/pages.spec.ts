import { expect, test } from '@playwright/test';
import {
  enterAsGuest,
  expectNoSidewaysScroll,
  firstTenderLink,
  PAGES,
  PEOPLE,
  signInAs,
  watchForErrors,
} from './helpers';

// T-02, U-02: every page opens with its heading, without errors and without sideways scrolling, at desktop width
// and at 375 px (the two Playwright projects).

test.describe('T-02 every page as a guest', () => {
  for (const p of PAGES.guest) {
    test(`T-02 ${p.path} opens for a guest`, async ({ page }) => {
      const errors = watchForErrors(page);
      await enterAsGuest(page);
      await page.goto(p.path);
      await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSidewaysScroll(page);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('T-02 every page as an admin', () => {
  for (const p of [...PAGES.guest, ...PAGES.admin]) {
    test(`T-02 ${p.path} opens for an admin`, async ({ page }) => {
      const errors = watchForErrors(page);
      await signInAs(page, PEOPLE.admin);
      await page.goto(p.path);
      await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSidewaysScroll(page);
      expect(errors).toEqual([]);
    });
  }

  test('T-02 a tender page opens with its facts and evidence', async ({ page }) => {
    const errors = watchForErrors(page);
    await signInAs(page, PEOPLE.admin);
    await page.goto('/tenders');
    await firstTenderLink(page).click();
    await page.waitForURL(/\/tenders\/[0-9a-f-]{36}/);
    await expect(page.getByText('Closes', { exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSidewaysScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe('U-06 pages for when something is wrong', () => {
  test('U-06 an address that is not a page shows a 404 page with a way back', async ({ page }) => {
    await enterAsGuest(page);
    const r = await page.goto('/no-such-page');
    expect(r?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'This page does not exist' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to the dashboard' })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('U-06 the tab icons are served before anyone signs in', async ({ request }) => {
    for (const [path, type] of [
      ['/favicon.ico', /image\/(x-icon|vnd\.microsoft\.icon)/],
      ['/icon.svg', /image\/svg\+xml/],
      ['/apple-icon.png', /image\/png/],
    ] as const) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect(r.status(), path).toBe(200);
      expect(r.headers()['content-type'], path).toMatch(type);
    }
  });

  test('U-06 every page names its icon', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('link[rel="icon"][href*="icon.svg"]')).toHaveCount(1);
  });
});
