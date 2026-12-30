import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** Saved sign-ins, so each person signs in once per screen size: sign-in allows 10 a minute (S-05). */
const AUTH_DIR = join(__dirname, '..', 'var', 'e2e-auth');

/** The dashboard's pages, by who can open them. One list, so a moved page changes one place. */
export const PAGES = {
  guest: [
    { path: '/home', heading: /Good (morning|afternoon|evening)|Home/ },
    { path: '/tenders', heading: 'Tenders' },
    { path: '/review', heading: 'Review queue' },
    { path: '/sources', heading: 'Sources' },
    { path: '/reports', heading: 'Reports' },
  ],
  admin: [
    { path: '/add', heading: 'Add a tender' },
    { path: '/whatsapp', heading: 'WhatsApp' },
    { path: '/settings', heading: 'Settings' },
    { path: '/profile', heading: 'My profile' },
  ],
};

/** Demo people from the seed. */
export const PEOPLE = { admin: 'Asha Rao', reviewer: 'Vikram Iyer', member: 'Neha Kulkarni' } as const;

/**
 * Sign in with the development person picker, as a tester would. Production has no picker (S-03). A session saved
 * earlier in the run is reused while it still works; `fresh` always signs in (for a test that ends its session).
 */
export async function signInAs(page: Page, name: string, opts: { fresh?: boolean } = {}) {
  await signIn(page, name, opts.fresh ?? false, (p) =>
    p
      .getByRole('region', { name: 'Development sign-in' })
      .getByRole('button', { name: new RegExp(name) })
      .click({ timeout: 5_000 }),
  );
}

export async function enterAsGuest(page: Page) {
  await signIn(page, 'guest', false, (p) =>
    p.getByRole('button', { name: 'Look around as a guest' }).click({ timeout: 5_000 }),
  );
}

async function signIn(page: Page, who: string, fresh: boolean, choose: (p: Page) => Promise<void>) {
  const file = join(AUTH_DIR, `${test.info().project.name}-${who.replace(/\W+/g, '-')}.json`);
  if (!fresh && existsSync(file)) {
    await page.context().addCookies(JSON.parse(readFileSync(file, 'utf8')).cookies);
    const me = await page.request.get('/api/me');
    if (me.ok()) return;
    await page.context().clearCookies();
  }
  await page.goto('/login');
  // The picker works once the page's script has loaded; a click before that does nothing, so try again.
  await expect(async () => {
    if (new URL(page.url()).pathname.startsWith('/login')) await choose(page);
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  mkdirSync(AUTH_DIR, { recursive: true });
  if (!fresh) await page.context().storageState({ path: file });
}

/** The first tender in a list that a person can see: a phone shows cards, and the table's links are hidden. */
export const firstTenderLink = (page: Page) =>
  page.locator('main a[href^="/tenders/"]').filter({ visible: true }).first();

/** On a phone the navigation sits behind the Menu button; open it when it is there. */
export async function openNav(page: Page) {
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) await menu.click();
}

/** Nothing on the page is wider than the screen: no sideways scrolling on a phone (U-02). */
export async function expectNoSidewaysScroll(page: Page) {
  const { scroll, view, wide } = await page.evaluate(() => {
    const view = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        // Inside a container that scrolls on purpose (a wide table), sideways scrolling is the design.
        let p = el.parentElement;
        while (p && p !== document.body) {
          if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return false;
          p = p.parentElement;
        }
        return r.width > 0 && style.visibility !== 'hidden' && r.right > view + 1;
      })
      .slice(0, 3)
      .map((el) => {
        const name = `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`;
        const text = (el.textContent ?? '').trim().slice(0, 40);
        return `${name} "${text}" ends at ${Math.round(el.getBoundingClientRect().right)}px`;
      });
    return { scroll: document.documentElement.scrollWidth, view, wide };
  });
  expect({ scroll, wide }, 'the page scrolls sideways').toEqual({ scroll: view, wide: [] });
}

/** Collects console errors and failed API calls while a test runs. */
export function watchForErrors(page: Page) {
  const errors: string[] = [];
  // "Failed to load resource" carries no address; the response handler below names it instead.
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Download the React DevTools|Failed to load resource/.test(m.text()))
      errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (url.pathname.endsWith('/favicon.ico')) return;
    if (r.status() >= 500 || (r.status() === 404 && r.request().resourceType() !== 'document'))
      errors.push(`${r.status()} ${r.request().method()} ${url.pathname}`);
  });
  return errors;
}
