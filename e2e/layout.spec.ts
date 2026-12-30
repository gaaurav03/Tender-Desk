import { expect, test } from '@playwright/test';
import { expectNoSidewaysScroll, PEOPLE, signInAs } from './helpers';

// U-02, U-07: the screens reviewers found hard to use on a phone, checked at 375 px.

test.describe('at 375 px', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) > 400, 'phone layout');

  test('U-07 review queue: picking an item brings its detail into view', async ({ page }) => {
    await signInAs(page, PEOPLE.reviewer);
    await page.goto('/review');
    const options = page.getByRole('listbox', { name: 'Review items' }).getByRole('option');
    await expect(options.first()).toBeVisible();
    const last = options.last();
    const title = (await last.locator('p').first().innerText()).trim();
    await last.getByRole('button').click();
    const detail = page.getByRole('heading', { level: 2, name: title }).first();
    await expect(detail).toBeInViewport();
    await expect(page.getByText(/\(\d+% sure\)|\(no confidence given\)/).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('U-07 sources: each run reads as a block, with no table to scroll sideways', async ({ page }) => {
    await signInAs(page, PEOPLE.admin);
    await page.goto('/sources');
    await expect(page.getByRole('heading', { level: 1, name: 'Sources' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Recent runs' }).first()).toBeVisible();
    await expect(page.locator('main table').filter({ visible: true })).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });

  test('U-07 WhatsApp: people are a strip, so the chat starts on the first screen', async ({ page }) => {
    await signInAs(page, PEOPLE.admin);
    await page.goto('/whatsapp');
    await expect(page.getByRole('button', { name: /Neha Kulkarni/ })).toBeVisible();
    await expect(page.getByText(/Business account/)).toBeInViewport();
    await expectNoSidewaysScroll(page);
  });
});

test('U-07 sources: a wide screen keeps the runs table', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) <= 400, 'wide layout');
  await signInAs(page, PEOPLE.admin);
  await page.goto('/sources');
  await expect(page.locator('main table').filter({ visible: true }).first()).toBeVisible();
});
