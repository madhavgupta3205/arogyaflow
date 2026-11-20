import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, signedIn, SHOTS } from './helpers';

// arogya-ui §6 screenshots for Prompt 10 at 1366×768: the review screen with the fusion
// viewer READY (real flow, average method), PENDING and FAILED (forced by rewriting the
// visit detail with page.route), the Diagnostics "Fusion today" chips (ready and a forced
// failed row with a long name), and the panel's loading state.

const DATASET = path.resolve(import.meta.dirname, '../../datasets/fusion');
const DOCTOR = 'neha@arogya.demo';
const LONG_NAME = 'Venkatasubramanian Raghunathan';

async function shot(page: Page, name: string) {
  await page.bringToFront();
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

function file(kind: 'MRI' | 'PET') {
  const f = path.join(DATASET, kind, '30043.png');
  if (!existsSync(f))
    throw new Error(`${f} missing: run fusion-service/scripts/download_dataset.sh`);
  return readFileSync(f);
}

interface Detail {
  visit: { _id: string; fusionStatus: string; reviewToken?: string };
  tests: { _id: string; testKey: string; status: string }[];
}

async function fusedReviewVisit(request: APIRequestContext) {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doc = await apiLogin(request, DOCTOR);
  const tech = await apiLogin(request, 'tech1@arogya.demo');
  const v = (
    await register(request, staff, {
      name: LONG_NAME,
      age: 58,
      gender: 'M',
      phone: '7033300002',
      chips: ['HEADACHE'],
      deptCode: 'N',
    })
  ).visit;
  await apiPost(request, doc, `/visits/${v._id}/call`, { reason: 'Fusion shots' });
  await apiPost(request, doc, `/visits/${v._id}/start`);
  await apiPost(request, doc, `/visits/${v._id}/order-tests`, {
    tests: [{ testKey: 'MRI' }, { testKey: 'PET' }],
  });
  const d = await apiGet<Detail>(request, staff, `/visits/${v._id}`);
  for (const o of d.tests) {
    const kind = o.testKey as 'MRI' | 'PET';
    const r = await request.post(`${API}/tests/${o._id}/complete`, {
      headers: bearer(tech),
      multipart: {
        files: {
          name: `${kind.toLowerCase()}-30043.png`,
          mimeType: 'image/png',
          buffer: file(kind),
        },
      },
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  await expect
    .poll(async () => (await apiGet<Detail>(request, staff, `/visits/${v._id}`)).visit.fusionStatus)
    .toBe('READY');
  await apiPost(request, staff, `/visits/${v._id}/check-in`);
  await apiPost(request, doc, `/visits/${v._id}/call`, { reason: 'Fusion shots review' });
  return { v, staff, doc, tech };
}

/** Serve the real visit detail with another fusion status (no fused result). */
async function forceStatus(page: Page, visitId: string, status: 'PENDING' | 'FAILED') {
  await page.route(new RegExp(`/api/visits/${visitId}$`), async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { visit: Record<string, unknown> };
    body.visit.fusionStatus = status;
    delete body.visit.fusion;
    await route.fulfill({ response: res, json: body });
  });
}

test('Fusion viewer and Diagnostics chip: ready, pending, failed', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { v, doc, tech } = await fusedReviewVisit(request);
  const doctor = await (await signedIn(browser, doc)).newPage();

  await test.step('review screen, fusion READY', async () => {
    await doctor.goto('/doctor');
    await doctor.getByRole('button', { name: 'Start consult' }).click();
    const viewer = doctor.getByTestId('fusion-viewer');
    await expect(viewer.getByTestId('fusion-panel-fused')).toHaveAttribute('data-state', 'ready');
    await expect(viewer.getByTestId('fusion-panel-blend')).toHaveAttribute('data-state', 'ready');
    await viewer.scrollIntoViewIfNeeded();
    await shot(doctor, 'fusion-review-ready');
    await viewer.getByRole('button', { name: /Technical details/ }).click();
    await expect(viewer.getByTestId('fusion-metric')).toHaveCount(4);
    await viewer.getByTestId('fusion-details').scrollIntoViewIfNeeded();
    await shot(doctor, 'fusion-review-details');
    // Keyboard: the zoom buttons and the slider are reachable with Tab, focus ring visible.
    await viewer.getByRole('button', { name: 'Zoom in' }).focus();
    await doctor.keyboard.press('Enter');
    await expect(viewer.getByTestId('fusion-zoom')).toHaveText('1.5×');
    await viewer.getByRole('button', { name: 'Zoom in' }).scrollIntoViewIfNeeded();
    await shot(doctor, 'fusion-review-zoom-focus');
  });

  await test.step('PENDING (forced)', async () => {
    await forceStatus(doctor, v._id, 'PENDING');
    await doctor.reload();
    const viewer = doctor.getByTestId('fusion-viewer');
    await expect(viewer.getByTestId('fusion-panel-fused')).toHaveAttribute('data-state', 'pending');
    await expect(viewer).toContainText('Fusing MRI and PET. This usually takes under a minute.');
    await expect(viewer.getByTestId('fusion-panel-mri')).toHaveAttribute('data-state', 'ready');
    await expect(viewer.getByTestId('fusion-details')).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: /Technical details/ })).toHaveCount(0);
    await viewer.scrollIntoViewIfNeeded();
    await shot(doctor, 'fusion-review-pending');
    await doctor.unrouteAll({ behavior: 'ignoreErrors' });
  });

  await test.step('FAILED (forced): originals, "Fusion unavailable", Try fusion again', async () => {
    await forceStatus(doctor, v._id, 'FAILED');
    await doctor.reload();
    const viewer = doctor.getByTestId('fusion-viewer');
    await expect(viewer.getByTestId('fusion-panel-fused')).toHaveAttribute('data-state', 'failed');
    await expect(viewer.getByTestId('fusion-panel-fused')).toContainText('Fusion unavailable');
    await expect(viewer.getByTestId('fusion-panel-pet')).toHaveAttribute('data-state', 'ready');
    await expect(viewer.getByRole('button', { name: 'Try fusion again' })).toBeVisible();
    await viewer.scrollIntoViewIfNeeded();
    await shot(doctor, 'fusion-review-failed');
    // The real visit is READY, so the server refuses the re-run: the toast says why.
    await viewer.getByRole('button', { name: 'Try fusion again' }).click();
    await expect(doctor.getByText("Couldn't start fusion again")).toBeVisible();
    await doctor.unrouteAll({ behavior: 'ignoreErrors' });
  });

  await test.step('Diagnostics: Fusion ready chip, a forced failed row, loading', async () => {
    const page = await (await signedIn(browser, tech)).newPage();
    await page.goto('/diagnostics');
    await page.getByRole('tab', { name: /Radiology/ }).click();
    const panel = page.getByTestId('fusion-panel');
    const row = panel.locator('[data-testid="fusion-row"]').filter({ hasText: LONG_NAME });
    await expect(row.getByTestId('fusion-chip')).toHaveText('Fusion ready');
    await panel.scrollIntoViewIfNeeded();
    await shot(page, 'fusion-diagnostics-ready');

    await page.route('**/api/tests/completed-today**', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { items: { visitId: string; fusionStatus: string }[] };
      for (const i of body.items) if (i.visitId === v._id) i.fusionStatus = 'FAILED';
      await route.fulfill({ response: res, json: body });
    });
    await page.reload();
    await page.getByRole('tab', { name: /Radiology/ }).click();
    await expect(row.getByTestId('fusion-chip')).toHaveText('Fusion failed');
    await expect(row.getByRole('button', { name: /Try fusion again for N/ })).toBeVisible();
    await panel.scrollIntoViewIfNeeded();
    await shot(page, 'fusion-diagnostics-failed');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route('**/api/tests/completed-today**', () => new Promise(() => {}));
    await page.reload();
    await panel.scrollIntoViewIfNeeded();
    await shot(page, 'fusion-diagnostics-loading');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.close();
  });

  await test.step('complete the review (frees Dr. Mehta)', async () => {
    await doctor.reload();
    await doctor.getByRole('button', { name: 'Complete', exact: true }).click();
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
  });
});
