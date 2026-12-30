import { expect, test } from '@playwright/test';
import { expectNoSidewaysScroll, firstTenderLink, PEOPLE, signInAs, watchForErrors } from './helpers';

// T-02: the main flow in the browser. A reviewer finds a tender, starts the review, comments, and the history shows
// it; an admin adds a tender by hand.

test('T-02 a reviewer starts a review and comments, and both show on the tender', async ({ page }) => {
  const errors = watchForErrors(page);
  await signInAs(page, PEOPLE.reviewer);
  // The list filtered to new, open tenders, as the filter chips set it: each one offers "Start review".
  // A started review leaves this list, so the next run (or a retry) takes another tender.
  await page.goto('/tenders?teamStatus=new&closing=open');
  await firstTenderLink(page).click();
  await page.waitForURL(/\/tenders\/[0-9a-f-]{36}/);
  await page.getByRole('button', { name: 'Start review' }).click();
  await expect(page.getByText('Reviewing').first()).toBeVisible();

  const note = `Fits our Java team (${test.info().project.name})`;
  await page.getByRole('tab', { name: 'Activity' }).click();
  await page.getByRole('textbox', { name: 'Comment' }).fill(note);
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page.getByText(note)).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.getByText(note)).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('T-02 an admin adds a tender by hand and lands on its page', async ({ page }) => {
  const errors = watchForErrors(page);
  await signInAs(page, PEOPLE.admin);
  await page.goto('/add');
  const title = `Browser test: development of a grievance portal ${Date.now().toString(36)}`;
  await page.getByLabel(/^Title/).fill(title);
  await page.getByLabel(/^Buyer/).fill('Browser Test Municipal Corporation');
  await page
    .getByLabel(/^Closing/)
    .first()
    .fill('20-08-2030 16:30');
  await page.getByRole('button', { name: 'Add tender', exact: true }).click();
  await page.waitForURL(/\/tenders\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  expect(errors).toEqual([]);
});
