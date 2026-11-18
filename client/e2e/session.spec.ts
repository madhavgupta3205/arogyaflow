import { expect, test, type Page } from '@playwright/test';

// Prompt 5 review: when /auth/me fails (not 401) the guarded pages used to render
// nothing. Now: a loading line while checking, and an error with Retry and Sign out.

const SHOTS = '.shots';

async function signedIn(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'staff1@arogya.demo', password: 'demo1234' },
  });
  expect(res.ok()).toBe(true);
  const { token } = (await res.json()) as { token: string };
  await page.addInitScript((t) => window.localStorage.setItem('arogya.token', t), token);
}

const isMe = (u: URL) => u.pathname === '/api/auth/me';

test('session check pending: a loading line, not a blank page', async ({ page }) => {
  await signedIn(page);
  await page.route(isMe, () => undefined); // never answers
  await page.goto('/staff/register');
  await expect(
    page.getByRole('status').filter({ hasText: 'Checking your session…' }),
  ).toBeVisible();
});

test('session check fails (500): error with Retry, then recovers', async ({ page }) => {
  await signedIn(page);
  await page.route(isMe, (r) =>
    r.fulfill({ status: 500, json: { error: { code: 'TEST', message: 'Forced' } } }),
  );
  await page.goto('/staff/register');
  await expect(page.getByRole('alert')).toHaveText("Couldn't check your session. Retrying…");
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/e2e-session-error@1366x768.png` });

  await page.unroute(isMe);
  await page.getByRole('button', { name: 'Retry now' }).click();
  await expect(page.getByRole('heading', { name: 'Register patient' })).toBeVisible();
});

test('session check fails on /: Sign out goes to the login page', async ({ page }) => {
  await signedIn(page);
  await page.route(isMe, (r) => r.fulfill({ status: 503, body: '' }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText("Couldn't check your session. Retrying…");
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.localStorage.getItem('arogya.token'))).toBeNull();
});

test('session check 401: straight to login, no error', async ({ page }) => {
  await signedIn(page);
  await page.route(isMe, (r) =>
    r.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'x' } } }),
  );
  await page.goto('/staff/register');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
