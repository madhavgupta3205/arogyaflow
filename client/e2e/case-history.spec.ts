import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiGet, apiLogin, apiPost, register, signedIn, SHOTS } from './helpers';

// Prompt 12 (§8A, structured part): the "Case history (from records)" card on the consult
// screen for Gurpreet Singh, the Neurology story patient (seed §8A.10): counts line,
// referral chain (E34), tests history, visit-ref chips that expand + scroll History; a
// first-visit patient (E30 / AC28); loading and error states. Screenshots at 1366×768 go
// to .shots/ (case-history-*). The review screen card is checked in doctor-view.spec.ts.

const DOCTOR = 'neha@arogya.demo';
const DOCTOR_NAME = 'Dr. Neha Mehta';
const GURPREET = {
  name: 'Gurpreet Singh',
  age: 45,
  gender: 'M',
  phone: '9876511003',
  chips: ['HEADACHE'],
  deptCode: 'N',
} as const;
const NEW_PATIENT = {
  name: 'Baldev Raj',
  age: 58,
  gender: 'M',
  phone: '7012200412',
  chips: ['HEADACHE'],
  deptCode: 'N',
} as const;

async function shot(page: Page, name: string) {
  await page.bringToFront();
  await page.screenshot({
    path: `${SHOTS}/case-history-${name}@1366x768.png`,
    animations: 'disabled',
  });
}

/** Call specific + start through the API, then the Doctor View shows the consult. */
async function callAndStart(
  request: APIRequestContext,
  token: string,
  page: Page,
  visitId: string,
) {
  await apiPost(request, token, `/visits/${visitId}/call`, { reason: 'Case history e2e' });
  await apiPost(request, token, `/visits/${visitId}/start`);
  await page.goto('/doctor');
  await expect(page.getByTestId('doctor-name')).toHaveText(DOCTOR_NAME);
  await expect(page.getByTestId('consult-panel')).toBeVisible();
}

test('case history from records: counts, referral chain, chips → History, first visit', async ({
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctorToken = await apiLogin(request, DOCTOR);
  const me = await apiGet<{ roster: { doctorName: string; status: string }[] }>(
    request,
    doctorToken,
    '/roster/today',
  );
  expect(me.roster.find((r) => r.doctorName === DOCTOR_NAME)?.status).toBe('AVAILABLE');

  const ctx = await signedIn(browser, doctorToken);
  const page = await ctx.newPage();
  const g = (await register(request, staff, GURPREET)).visit;
  await callAndStart(request, doctorToken, page, g._id);

  const panel = page.getByTestId('consult-panel');
  const card = panel.getByTestId('case-history');

  await test.step('card: title, no AI label, counts, open items, tests, source note', async () => {
    await expect(card.getByRole('button', { name: 'Case history (from records)' })).toBeVisible();
    await expect(card).not.toContainText(/\bAI\b/);
    // Seed: Medicine (referred) → Neurology (CT, reviewed), then 3 Neurology visits.
    await expect(card.getByTestId('case-counts')).toContainText('5 previous visits');
    await expect(card.getByTestId('case-counts')).toContainText('Neurology ×4');
    await expect(card.getByTestId('case-counts')).toContainText('General Medicine ×1');
    await expect(card.getByTestId('case-open-items')).toBeVisible();
    await expect(card.getByTestId('case-tests')).toContainText('CT Scan');
    await expect(card.getByTestId('case-tests')).toContainText('Normal study');
    await expect(card).toContainText('Report files are not read');
    await expect(card.getByTestId('case-timeline-row')).toHaveCount(5);
  });

  await test.step('E34: the referral chain is one group of two rows', async () => {
    const chain = card
      .locator('tbody[data-chain]')
      .filter({ has: page.getByText('Referred to Neurology') });
    await expect(chain.getByTestId('case-timeline-row')).toHaveCount(2);
    await expect(chain).toContainText('From General Medicine');
  });
  await shot(page, 'ready');
  // The card body, scrolled to its top and then to its tests table.
  await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, 'ready-card');
  await card.getByTestId('case-tests').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'ready-tests');

  await test.step('a chip expands that visit in History and scrolls to it (AC29)', async () => {
    const detail = await apiGet<{ history: { _id: string }[] }>(
      request,
      doctorToken,
      `/visits/${g._id}`,
    );
    const v1 = card.getByTestId('case-timeline-row').last().getByTestId('visit-ref-chip').last();
    await expect(v1).toHaveAttribute('data-ref', 'V1');
    // Every chip on the card points at a visit in the History list.
    const chips = card.getByTestId('visit-ref-chip');
    expect(await chips.count()).toBeGreaterThan(5);
    for (const c of await chips.all()) await expect(c).toBeEnabled();

    const items = panel.getByTestId('history-item');
    await expect(items).toHaveCount(detail.history.length);
    await expect(panel.locator('[data-testid="history-item"] [data-state="open"]')).toHaveCount(0);
    await v1.click();
    const oldestId = await panel.getByTestId('history-item').last().getAttribute('data-visit-id');
    const target = panel.locator(`[data-testid="history-item"][data-visit-id="${oldestId}"]`);
    await expect(target.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
    await expect(target).toBeInViewport();
    await expect(target.getByRole('button').first()).toBeFocused();
    await expect(target).toContainText('Referred to Neurology today.');
    await shot(page, 'chip-history');
    // Only that one visit opened; a second chip opens another without closing the first.
    await expect(panel.locator('[data-testid="history-item"] [aria-expanded="true"]')).toHaveCount(
      1,
    );
    await card
      .getByTestId('case-timeline-row')
      .first()
      .getByTestId('visit-ref-chip')
      .last()
      .click();
    const newest = panel.getByTestId('history-item').first();
    await expect(newest.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
    await expect(newest).toBeInViewport();
    await expect(panel.locator('[data-testid="history-item"] [aria-expanded="true"]')).toHaveCount(
      2,
    );
  });

  await test.step('loading and error states (forced)', async () => {
    const url = '**/api/visits/*/summary';
    await page.route(url, async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue().catch(() => {});
    });
    await page.reload();
    await expect(card.getByText('Loading').first()).toBeAttached();
    await shot(page, 'loading');
    await expect(card.getByTestId('case-counts')).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });
    await page.route(url, (route) =>
      route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } }),
    );
    await page.reload();
    // TanStack Query retries 3 times (≈ 7 s) before showing the error.
    await expect(card.getByText(/Couldn't load the case history\./)).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, 'error');
    await page.unrouteAll({ behavior: 'wait' });
  });

  await test.step('finish Gurpreet; consult continues normally', async () => {
    await apiPost(request, doctorToken, `/visits/${g._id}/complete`, { notes: 'e2e' });
  });

  await test.step('E30 / AC28: a first-visit patient shows "First visit — no previous records."', async () => {
    const n = (await register(request, staff, NEW_PATIENT)).visit;
    const summaryCalls: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/summary')) summaryCalls.push(r.method());
    });
    await callAndStart(request, doctorToken, page, n._id);
    await expect(card.getByTestId('case-first-visit')).toHaveText(
      'First visit — no previous records.',
    );
    await expect(panel.getByTestId('history-item')).toHaveCount(0);
    expect(summaryCalls.every((m) => m === 'GET')).toBe(true);
    await shot(page, 'first-visit');
    await apiPost(request, doctorToken, `/visits/${n._id}/complete`, { notes: 'e2e' });
  });

  await ctx.close();
});
