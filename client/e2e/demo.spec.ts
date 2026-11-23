import { execSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, bearer, signedIn, SHOTS } from './helpers';

// PRD §19 demo mode end to end (LLM off, fusion average, Playwright's server):
//  1. Preload morning → ~40 waiting patients across depts, the 90-min cap visible.
//  2. Start: a human doctor (Anil, Doctor View open) calls, starts and completes patients
//     while the bots drive every other doctor; the bots never touch Anil's patient.
//  3. Stats and Audit show the simulated activity.
//  4. Stop → Reset: every simulated record is gone, the seeded data is exactly as before,
//     and the next real patient gets M-001.
// The demo runs after OPD close time too: the spec moves opdCloseTime (approved Q1), and
// puts it back afterwards (the next reseed would too).

const ROOT = path.resolve(import.meta.dirname, '../..');
const run = (cmd: string) => execSync(cmd, { cwd: ROOT, encoding: 'utf8' });
type Counts = Record<string, { all: number; simulated: number }> & {
  counters: Record<string, number>;
};
const counts = (): Counts =>
  JSON.parse(run('npm run -s db:counts -w server').trim().split('\n').at(-1)!) as Counts;

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

interface QueueView {
  newLane: { token: string; tags?: string[]; capped?: boolean }[];
  reviewLane: unknown[];
}
interface RosterRow {
  doctorName: string;
  currentToken: string | null;
}

test.describe.configure({ timeout: 240_000 });

test.beforeAll(() => {
  run('npm run -s settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00');
});
test.afterAll(async ({ request }) => {
  // Never leave the simulator running or simulated patients behind for the next spec,
  // even when a step above failed.
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  await request.post(`${API}/demo/stop`, { headers: bearer(staff) });
  await request.post(`${API}/demo/reset`, { headers: bearer(staff) });
  run('npm run -s settings -w server -- opdCloseTime=default registrationCloseTime=default');
});

test('demo: preload, human + bot doctors, stats and audit, reset keeps seeded data', async ({
  browser,
  request,
}) => {
  const staffToken = await apiLogin(request, 'staff1@arogya.demo');
  const before = counts();
  expect(before.visits.simulated).toBe(0);

  const desk = await (await signedIn(browser, staffToken)).newPage();
  const anil = await (
    await signedIn(browser, await apiLogin(request, 'anil@arogya.demo'))
  ).newPage();

  await test.step('Demo page: stopped, defaults, the 0% hint', async () => {
    await desk.goto('/staff/demo');
    await expect(desk.getByTestId('demo-running')).toHaveText('Stopped');
    await expect(desk.getByTestId('demo-dept-hint')).toHaveText(
      'Set a department to 0% to keep it free for live patients.',
    );
    await expect(desk.getByLabel('New patient every')).toHaveValue('20');
    await shot(desk, 'demo-stopped');
  });

  await test.step('Preload morning → ~40 waiting, the cap visible', async () => {
    await desk.getByLabel('Use real triage (calls the LLM for each patient)').uncheck();
    await desk.getByRole('button', { name: 'Preload morning' }).click();
    await expect(desk.getByTestId('demo-preload-state')).toHaveText('Preloaded 40 patients.', {
      timeout: 60_000,
    });
    let waiting = 0;
    let capped = 0;
    for (const d of ['M', 'O', 'N']) {
      const q = await apiGet<QueueView>(request, staffToken, `/queues/${d}`);
      waiting += q.newLane.length;
      capped += q.newLane.filter((r) => r.capped).length;
    }
    expect(waiting).toBeGreaterThanOrEqual(37);
    expect(capped).toBeGreaterThanOrEqual(1);
    await desk.goto('/staff/queues?dept=M');
    await expect(desk.getByTestId('lane-NEW').getByText('Capped').first()).toBeVisible();
  });

  await test.step('Anil opens the Doctor View → driven by a human', async () => {
    await anil.goto('/doctor');
    await expect(anil.getByRole('button', { name: 'Call next' })).toBeEnabled();
    await desk.goto('/staff/demo');
    const row = desk.getByTestId('demo-doctor').filter({ hasText: 'Dr. Anil Sharma' });
    await expect(row).toHaveAttribute('data-driver', 'HUMAN');
    // Before Start nobody drives the other doctors. (Vikram: no earlier spec opens his
    // Doctor View, so he isn't inside a 30 s human grace period.)
    await expect(
      desk.getByTestId('demo-doctor').filter({ hasText: 'Dr. Vikram Verma' }),
    ).toHaveAttribute('data-driver', 'NO_BOTS');
    await desk.getByLabel('Use real triage (calls the LLM for each patient)').uncheck();
    await desk.getByRole('button', { name: 'Start' }).click();
    await expect(desk.getByTestId('demo-running')).toHaveText(/^Running since \d{2}:\d{2}$/);
    await expect(row).toHaveAttribute('data-driver', 'HUMAN');
    await expect(row).toContainText('Human (Doctor View open)');
    await expect(
      desk.getByTestId('demo-doctor').filter({ hasText: 'Dr. Vikram Verma' }),
    ).toHaveAttribute('data-driver', 'BOT');
  });

  await test.step('bots call patients for the other doctors', async () => {
    await expect
      .poll(
        async () => {
          const r = await apiGet<{ roster: RosterRow[] }>(request, staffToken, '/roster/today');
          return r.roster.filter((x) => x.doctorName !== 'Dr. Anil Sharma' && x.currentToken)
            .length;
        },
        { timeout: 30_000 },
      )
      .toBeGreaterThanOrEqual(3);
    await shot(desk, 'demo-running');
  });

  await test.step('Anil calls, starts and completes two patients; bots leave his patient alone', async () => {
    for (let i = 0; i < 2; i++) {
      await anil.getByRole('button', { name: 'Call next' }).click();
      await expect(anil.getByTestId('called-panel')).toBeVisible();
      const token = (await anil.getByTestId('called-token').textContent()) ?? '';
      expect(token).toMatch(/^M-\d{3}$/);
      if (i === 0) {
        // Longer than a bot's call → start (3–8 s): still waiting for Anil.
        await anil.waitForTimeout(10_000);
        await expect(anil.getByTestId('called-panel')).toBeVisible();
      }
      await anil.getByRole('button', { name: 'Start consult' }).click();
      const panel = anil.getByTestId('consult-panel');
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'Complete' }).click();
      await expect(anil.getByTestId('active-empty')).toBeVisible();
    }
  });

  await test.step('Stats and Audit show the morning', async () => {
    await desk.goto('/staff/stats');
    await expect(desk.getByTestId('count-registered')).not.toHaveText('0');
    await expect(desk.getByTestId('count-seen')).not.toHaveText('0');
    await expect(desk.getByRole('img', { name: /Bar chart of average wait/ })).toBeVisible();
    await shot(desk, 'stats-busy');
    await desk.goto('/staff/audit');
    await expect(desk.getByTestId('audit-row').first()).toBeVisible();
    await expect(
      desk.getByTestId('audit-row').filter({ hasText: 'Dr. Anil Sharma' }).first(),
    ).toBeVisible();
    await expect(desk.getByTestId('audit-row').getByText('Simulated').first()).toBeVisible();
    await shot(desk, 'audit-busy');
  });

  await test.step('Stop → Reset: only simulated data goes', async () => {
    await desk.goto('/staff/demo');
    await desk.getByRole('button', { name: 'Stop' }).click();
    await expect(desk.getByTestId('demo-running')).toHaveText('Stopped');
    await desk.getByRole('button', { name: 'Reset' }).click();
    const dialog = desk.getByRole('dialog');
    await expect(dialog).toContainText('Real and seeded data stay.');
    await shot(desk, 'demo-reset-dialog');
    await dialog.getByRole('button', { name: 'Delete simulated data' }).click();
    await expect(desk.getByText(/^Removed \d+ visits and \d+ patients\.$/)).toBeVisible();
    await expect(desk.getByTestId('demo-sim-patients')).toHaveText('0');

    const after = counts();
    for (const k of ['visits', 'patients', 'testOrders', 'auditLog', 'caseSummaries']) {
      expect(after[k], k).toEqual(before[k]);
    }
    for (const d of ['M', 'O', 'N']) {
      const q = await apiGet<QueueView>(request, staffToken, `/queues/${d}`);
      expect(q.newLane.length + q.reviewLane.length, d).toBe(0);
    }
    // Today's token counters are back where the real patients left them, so the next real
    // patient continues the real sequence (reset.test.ts registers one and gets it).
    expect(after.counters).toEqual(before.counters);
  });
});
