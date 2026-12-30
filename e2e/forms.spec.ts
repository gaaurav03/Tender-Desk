import { expect, test } from '@playwright/test';
import { expectNoSidewaysScroll, PEOPLE, signInAs } from './helpers';

// U-04: a refused save cannot be missed, each error sits next to its field, and the rules are on screen first.

test('U-04 an empty form lists what to fix at the top, takes the focus, and each line jumps to its field', async ({
  page,
}) => {
  await signInAs(page, PEOPLE.admin);
  await page.goto('/add');
  // The rule is said before it is broken.
  await expect(page.getByText('At least 5 characters, as the portal or email gives it')).toBeVisible();
  await page.getByRole('button', { name: 'Add tender' }).click();

  const summary = page.getByRole('alert').filter({ hasText: 'before saving' });
  await expect(summary).toBeVisible();
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Fix these 3 things before saving');
  await expect(summary.getByRole('link')).toHaveText([
    'Title: Enter the tender title',
    'Buyer: Enter the buyer',
    'Closing date: Enter the closing date',
  ]);
  await expectNoSidewaysScroll(page);

  await summary.getByRole('link', { name: /^Title/ }).click();
  const title = page.getByLabel('Title');
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
});

test('U-04 a short title gets the rule the screen states, in the same words as the server', async ({ page }) => {
  await signInAs(page, PEOPLE.admin);
  await page.goto('/add');
  await page.getByLabel('Title').fill('ERP');
  await page.getByLabel('Buyer').fill('Municipal Corporation');
  await page.getByLabel('Closing date and time (IST)').fill('21-08-2030 11:00');
  await page.getByRole('button', { name: 'Add tender' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'before saving' })).toContainText(
    'Title: Use at least 5 characters',
  );
});
