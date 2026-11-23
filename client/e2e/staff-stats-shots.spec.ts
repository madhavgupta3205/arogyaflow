import { expect, test, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, signedIn, SHOTS } from './helpers';

// arogya-ui §6: Stats, Audit and Demo at 1366×768 in the states the real flow doesn't
// reach (empty, loading, error, page 2, the after-close and no-dataset notices, long
// Indian names). The busy shots come from demo.spec.ts.

const LONG = 'Dr. Venkatasubramanian Raghunathan';

/** Today as whole IST days, the way the Audit page asks for it. */
function todayRange(): string {
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const from = new Date(`${day}T00:00:00+05:30`);
  return `from=${from.toISOString()}&to=${new Date(from.getTime() + 86_400_000 - 1).toISOString()}`;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

async function noOverflow(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(over, 'page overflows horizontally').toBe(false);
}

const w = (called: number, avg: number | null, max: number | null) => ({
  called,
  avgMinutes: avg,
  maxMinutes: max,
});
const zeroBlock = {
  counts: { registered: 0, seen: 0, waiting: 0, referred: 0, emergency: 0, noShows: 0 },
  waits: {
    URGENT: w(0, null, null),
    PRIORITY: w(0, null, null),
    ROUTINE: w(0, null, null),
    REVIEW: w(0, null, null),
  },
  capped: 0,
  bandChanges: { staff: 0, doctors: 0 },
  specificCalls: 0,
  triage: {
    total: 0,
    confidence: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    confidencePct: { HIGH: null, MEDIUM: null, LOW: null },
    llm: { ok: 0, failed: 0, skipped: 0 },
    fallbackPct: null,
  },
  consult: { NEW: { count: 0, avgMinutes: null }, REVIEW: { count: 0, avgMinutes: null } },
};
const stats = (o: object = {}) => ({
  date: '2026-11-23',
  dept: null,
  maxWaitMinutes: 90,
  generatedAt: new Date().toISOString(),
  ...zeroBlock,
  ...o,
});

const auditItem = (i: number, o: object = {}) => ({
  _id: `a${i}`,
  at: new Date(Date.now() - i * 60_000).toISOString(),
  actorUserId: 'u1',
  actorRole: 'DOCTOR',
  actorName: LONG,
  action: 'CALL_SPECIFIC',
  token: 'M-031',
  deptCode: 'M',
  reason: 'Elderly patient feeling faint in the waiting hall, seen out of turn',
  details: { lane: 'NEW', band: 'PRIORITY', waitMinutes: 47 },
  isSimulated: i % 2 === 0,
  ...o,
});

test('Stats: empty, loading, error, a dept tab, and a long-tail chart', async ({
  browser,
  request,
}) => {
  const ctx = await signedIn(browser, await apiLogin(request, 'staff1@arogya.demo'));
  const page = await ctx.newPage();

  await test.step('empty (no patients registered today)', async () => {
    await page.route('**/api/stats/today**', (r) => r.fulfill({ json: stats() }));
    await page.goto('/staff/stats');
    await expect(page.getByText('No patients registered today.')).toBeVisible();
    await shot(page, 'stats-empty');
    await page.getByRole('tab', { name: 'Neurology' }).click();
    await expect(page).toHaveURL(/dept=N/);
    await expect(page.getByText('No patients registered today in Neurology.')).toBeVisible();
  });

  await test.step('busy with one long wait (axis and labels fit)', async () => {
    await page.unrouteAll();
    await page.route('**/api/stats/today**', (r) =>
      r.fulfill({
        json: stats({
          counts: { registered: 64, seen: 41, waiting: 19, referred: 2, emergency: 1, noShows: 3 },
          waits: {
            URGENT: w(7, 4.2, 11),
            PRIORITY: w(15, 26.5, 61),
            ROUTINE: w(17, 88.4, 132),
            REVIEW: w(2, 0.4, 1),
          },
          capped: 6,
          bandChanges: { staff: 3, doctors: 1 },
          specificCalls: 2,
          triage: {
            total: 64,
            confidence: { HIGH: 40, MEDIUM: 20, LOW: 4 },
            confidencePct: { HIGH: 62.5, MEDIUM: 31.3, LOW: 6.3 },
            llm: { ok: 55, failed: 3, skipped: 6 },
            fallbackPct: 5.2,
          },
          consult: { NEW: { count: 39, avgMinutes: 5.6 }, REVIEW: { count: 2, avgMinutes: 2.1 } },
        }),
      }),
    );
    await page.goto('/staff/stats');
    await expect(page.getByTestId('wait-ROUTINE')).toContainText('88 min');
    await expect(page.getByRole('img', { name: /Routine 88 min/ })).toBeVisible();
    await noOverflow(page);
    await shot(page, 'stats-long-wait');
    // Hover tooltip on a bar.
    await page.locator('.recharts-bar-rectangle').nth(2).hover();
    await expect(page.getByText('17 called · average 88 min · longest 132 min')).toBeVisible();
    await shot(page, 'stats-tooltip');
  });

  await test.step('error (retries, then Retry now)', async () => {
    await page.unrouteAll();
    await page.route('**/api/stats/today**', (r) =>
      r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'down' } } }),
    );
    await page.goto('/staff/stats');
    await expect(page.getByText("Couldn't load today's stats. Retrying…")).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, 'stats-error');
  });

  await test.step('loading', async () => {
    await page.unrouteAll();
    await page.route('**/api/stats/today**', () => new Promise(() => {}));
    await page.goto('/staff/stats');
    await expect(page.getByTestId('stats-loading')).toBeVisible();
    await shot(page, 'stats-loading');
  });
});

test('Audit: filters in the URL, page 2, long names, empty, error, loading', async ({
  browser,
  request,
}) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const ctx = await signedIn(browser, staff);
  const page = await ctx.newPage();

  await test.step('real entries, filtered by action', async () => {
    // A real band change and a roster change (the seed has no audit entries).
    const reg = await register(request, staff, {
      name: 'Venkatasubramanian Raghunathan',
      age: 52,
      gender: 'M',
      phone: '9800022233',
      chips: ['FEVER'],
      deptCode: 'O',
    });
    await apiPost(request, staff, `/visits/${reg.visit._id}/band`, {
      band: 'URGENT',
      reason: 'Looks pale and drowsy at the counter',
    });
    const roster = await apiGet<{ roster: { id: string; doctorName: string }[] }>(
      request,
      staff,
      '/roster/today',
    );
    const vikram = roster.roster.find((r) => r.doctorName === 'Dr. Vikram Verma')!;
    await request.patch(`${API}/roster/${vikram.id}`, {
      headers: bearer(staff),
      data: { status: 'BREAK' },
    });
    await request.patch(`${API}/roster/${vikram.id}`, {
      headers: bearer(staff),
      data: { status: 'AVAILABLE' },
    });

    // Earlier specs write audit entries today too: compare with the API.
    const today = await apiGet<{ total: number }>(request, staff, `/audit?${todayRange()}`);
    const bands = await apiGet<{ total: number }>(
      request,
      staff,
      `/audit?${todayRange()}&action=BAND_CHANGED`,
    );
    await page.goto('/staff/audit');
    await expect(page.getByTestId('audit-row')).toHaveCount(Math.min(today.total, 50));
    await shot(page, 'audit-today');
    await page.getByTestId('audit-action').click();
    await page.getByRole('option', { name: 'Band changed' }).click();
    await expect(page).toHaveURL(/action=BAND_CHANGED/);
    await expect(page.getByTestId('audit-row')).toHaveCount(Math.min(bands.total, 50));
    const mine = page
      .getByTestId('audit-row')
      .filter({ hasText: 'Looks pale and drowsy at the counter' });
    await expect(mine).toContainText('Priority → Urgent');
    await shot(page, 'audit-filtered');
  });

  await test.step('page 2 of 120, long actor name and reason', async () => {
    await page.route('**/api/audit?**', (r) => {
      const url = new URL(r.request().url());
      const p = Number(url.searchParams.get('page'));
      r.fulfill({
        json: {
          items: Array.from({ length: p === 3 ? 20 : 50 }, (_, i) =>
            auditItem(
              i,
              i === 1
                ? {
                    action: 'ROSTER_CHANGED',
                    token: null,
                    actorRole: 'STAFF',
                    actorName: 'Staff One',
                    reason: undefined,
                    details: {
                      dept: 'O',
                      from: { status: 'AVAILABLE', roomCode: '201' },
                      to: { status: 'BREAK' },
                    },
                  }
                : {},
            ),
          ),
          page: p,
          limit: 50,
          total: 120,
        },
      });
    });
    await page.goto('/staff/audit?page=2');
    await expect(page.getByTestId('audit-range')).toHaveText('51–100 of 120');
    await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();
    await noOverflow(page);
    await shot(page, 'audit-page2');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('audit-range')).toHaveText('101–120 of 120');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  await test.step('empty', async () => {
    await page.unrouteAll();
    await page.route('**/api/audit?**', (r) =>
      r.fulfill({ json: { items: [], page: 1, limit: 50, total: 0 } }),
    );
    await page.goto('/staff/audit');
    await expect(page.getByText('No audit entries for these filters.')).toBeVisible();
    await shot(page, 'audit-empty');
  });

  await test.step('error', async () => {
    await page.unrouteAll();
    await page.route('**/api/audit?**', (r) =>
      r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'down' } } }),
    );
    await page.goto('/staff/audit');
    await expect(page.getByText("Couldn't load the audit log. Retrying…")).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, 'audit-error');
  });

  await test.step('loading', async () => {
    await page.unrouteAll();
    await page.route('**/api/audit?**', () => new Promise(() => {}));
    await page.goto('/staff/audit');
    await expect(page.getByTestId('audit-table').getByText('Loading')).toBeAttached();
    await shot(page, 'audit-loading');
  });
});

test('Demo: after-close and no-dataset notices, long names, errors, a bad mix, load error', async ({
  browser,
  request,
}) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const page = await (await signedIn(browser, staff)).newPage();
  const real = await apiGet<Record<string, unknown> & { doctors: Record<string, unknown>[] }>(
    request,
    staff,
    '/demo/status',
  );

  await test.step('running after close, no dataset, a long name, recent problems', async () => {
    await page.route('**/api/demo/status', (r) =>
      r.fulfill({
        json: {
          ...real,
          running: true,
          startedAt: new Date(Date.now() - 600_000).toISOString(),
          afterClose: true,
          datasetPairs: 0,
          simulated: {
            patients: 52,
            visits: 55,
            byStatus: { WAITING: 21, CALLED: 3, IN_CONSULT: 2, TESTS_PENDING: 2, COMPLETED: 27 },
          },
          activity: {
            arrivals: 15,
            emergencies: 1,
            calls: 31,
            notHere: 1,
            consultsCompleted: 27,
            testsOrdered: 4,
            testsCompleted: 2,
            checkIns: 1,
            skipped: 2,
          },
          doctors: [
            {
              ...real.doctors[0],
              name: LONG,
              driver: 'HUMAN',
              token: 'M-014',
              patientSimulated: false,
              status: 'BUSY',
            },
            ...real.doctors.slice(1).map((d, i) => ({
              ...d,
              driver: i === 2 ? 'NOT_ACTING' : 'BOT',
              status: i === 2 ? 'BREAK' : 'BUSY',
              token: i === 2 ? null : `X-0${i}`,
            })),
          ],
          errors: [
            {
              at: new Date().toISOString(),
              action: 'technician: MRI',
              message: 'Fusion service did not answer within 60 s',
            },
          ],
        },
      }),
    );
    await page.goto('/staff/demo');
    await expect(page.getByTestId('demo-after-close')).toContainText(
      'npm run settings -w server -- opdCloseTime=23:59',
    );
    await expect(page.getByText(/Fusion dataset not found/)).toBeVisible();
    await expect(page.getByText('Stop the demo to change the controls.')).toBeVisible();
    await noOverflow(page);
    await shot(page, 'demo-notices');
  });

  await test.step('a mix that does not add up blocks Start', async () => {
    await page.unrouteAll();
    await page.goto('/staff/demo');
    await page.getByLabel('Medicine').fill('40');
    await expect(page.getByText('Total 90% · Must add up to 100%.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start' })).toBeDisabled();
    await page.getByLabel('Medicine').fill('0');
    await page.getByLabel('Orthopaedics').fill('75');
    await expect(page.getByText('Total 100%', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled();
    await shot(page, 'demo-medicine-free');
  });

  await test.step('status error', async () => {
    await page.route('**/api/demo/status', (r) =>
      r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'down' } } }),
    );
    await page.goto('/staff/demo');
    await expect(page.getByText("Couldn't load the demo status. Retrying…")).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, 'demo-error');
  });
});
