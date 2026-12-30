import { expect, test } from '@playwright/test';
import { enterAsGuest, firstTenderLink, openNav, PEOPLE, signInAs } from './helpers';

// S-01, S-02, D-013 in the browser: what each kind of visitor can see and do.

test('S-01 a visitor who is not signed in is sent to the sign-in page', async ({ page }) => {
  await page.goto('/tenders');
  await page.waitForURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Sign in to Tender Desk' })).toBeVisible();
});

test('D-013 a guest reads tenders but has no buttons that change them', async ({ page }) => {
  await enterAsGuest(page);
  await page.goto('/tenders');
  await firstTenderLink(page).click();
  await page.waitForURL(/\/tenders\/[0-9a-f-]{36}/);
  await expect(page.getByText(/Read-only guest view/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start review' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveCount(0);
});

test('S-02 a guest sees no team member names, phone numbers or messages', async ({ page }) => {
  await enterAsGuest(page);
  await page.goto('/home');
  await page.waitForLoadState('networkidle');
  const text = await page.locator('body').innerText();
  for (const name of Object.values(PEOPLE)) expect(text).not.toContain(name);
  expect(text).not.toMatch(/\+91\s?98000/);
  // WhatsApp and Settings are not in a guest's menu.
  await openNav(page);
  await expect(page.getByRole('link', { name: 'Tenders', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
});

test('S-01 a member does not see Settings, and is told so if they open it', async ({ page }) => {
  await signInAs(page, PEOPLE.member);
  await openNav(page);
  await expect(page.getByRole('link', { name: 'Tenders', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await page.goto('/settings');
  await expect(page.getByText('Admins only')).toBeVisible();
});

test('S-05 signing out ends the session', async ({ page }) => {
  await signInAs(page, PEOPLE.admin, { fresh: true });
  await openNav(page);
  await page
    .getByRole('button', { name: new RegExp(PEOPLE.admin) })
    .first()
    .click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await page.goto('/tenders');
  await page.waitForURL(/\/login/);
});
