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
