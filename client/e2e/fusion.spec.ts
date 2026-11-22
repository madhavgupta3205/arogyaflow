import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, signedIn } from './helpers';

// Prompt 10 verification (§9.5 trigger, §10.6 viewer, §11.3, §11.4, §15 fusion:changed).
// The server runs FUSION_METHOD=average (playwright.config), so fusion is fast and
// deterministic; the real SwinFusion run is the manual smoke test.
//  1. Dr. Neha Mehta (Neurology) orders MRI + PET through the Doctor View.
//  2. The technician uploads a real Harvard AANLIB pair (datasets/fusion, pair 25015):
//     MRI first (no fusion yet), then PET → toast "Fusion started" → chip "Fusion ready".
//  3. Staff check the patient in for review (T12).
//  4. The doctor's review screen shows MRI | PET | Fused, the label, the blend slider
//     (moved with the mouse and the keyboard), synced zoom and the Technical details.
// The review is completed at the end so Dr. Mehta is free for later specs.

const DATASET = path.resolve(import.meta.dirname, '../../datasets/fusion');
const PAIR = '25015.png';
const DOCTOR = 'neha@arogya.demo';
const DOCTOR_NAME = 'Dr. Neha Mehta';
const PATIENT = {
  name: 'Gurpreet Singh',
  age: 45,
  gender: 'M',
  phone: '7033300001',
  chips: ['HEADACHE'],
  deptCode: 'N',
} as const;

function datasetFile(kind: 'MRI' | 'PET'): string {
  const file = path.join(DATASET, kind, PAIR);
  if (!existsSync(file)) {
    throw new Error(
      `${file} is missing. Download the pairs first: fusion-service/scripts/download_dataset.sh`,
    );
  }
  return file;
}

const rowFor = (page: Page, token: string, test: string) =>
  page.locator(`[data-testid="worklist-row"][data-token="${token}"][data-test="${test}"]`);

async function upload(tech: Page, token: string, test: 'MRI' | 'PET', testName: string) {
  await tech.getByRole('button', { name: `Open ${testName} for ${token}` }).click();
  const drawer = tech.getByTestId('order-drawer');
  await expect(drawer).toBeVisible();
  await tech.getByTestId('file-input').setInputFiles(datasetFile(test));
  await expect(drawer.getByRole('list', { name: 'Files to upload' })).toContainText(PAIR);
  await drawer.getByRole('button', { name: 'Mark completed' }).click();
  await expect(drawer).toBeHidden();
  await expect(rowFor(tech, token, test)).toHaveCount(0);
}

const naturalWidth = (img: Locator) => img.evaluate((el) => (el as HTMLImageElement).naturalWidth);

test('Fusion: order MRI + PET → upload a real pair → fusion ready → review viewer', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctorToken = await apiLogin(request, DOCTOR);
  const techToken = await apiLogin(request, 'tech1@arogya.demo');
  const roster = await apiGet<{ roster: { doctorName: string; status: string }[] }>(
    request,
    doctorToken,
    '/roster/today',
  );
  expect(roster.roster.find((r) => r.doctorName === DOCTOR_NAME)?.status).toBe('AVAILABLE');

  const doctor = await (await signedIn(browser, doctorToken)).newPage();
  const tech = await (await signedIn(browser, techToken)).newPage();
  const staffCtx = await signedIn(browser, staff);
  const v = (await register(request, staff, PATIENT)).visit;

  await test.step('doctor orders MRI + PET (T9)', async () => {
    await doctor.goto('/doctor');
    await expect(doctor.getByTestId('doctor-name')).toHaveText(DOCTOR_NAME);
    await apiPost(request, doctorToken, `/visits/${v._id}/call`, { reason: 'Fusion e2e' });
    await expect(doctor.getByTestId('called-token')).toHaveText(v.token);
    await doctor.getByRole('button', { name: 'Start consult' }).click();
    await doctor.getByRole('button', { name: 'Order tests' }).click();
    const dialog = doctor.getByRole('dialog');
    await dialog.getByTestId('order-test-MRI').getByRole('checkbox').click();
    await dialog.getByTestId('order-test-PET').getByRole('checkbox').click();
    await dialog.getByRole('button', { name: 'Order tests' }).click();
    await expect(dialog).toBeHidden();
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
  });

  await test.step('technician uploads MRI, then PET → Fusion started → Fusion ready', async () => {
    await tech.goto('/diagnostics');
    await tech.getByRole('tab', { name: /Radiology/ }).click();
    await expect(rowFor(tech, v.token, 'MRI')).toBeVisible();

    await upload(tech, v.token, 'MRI', 'MRI (brain)');
    // E22 until the pair is complete: no fusion yet.
    const detail = await apiGet<{ visit: { fusionStatus: string } }>(
      request,
      staff,
      `/visits/${v._id}`,
    );
    expect(detail.visit.fusionStatus).toBe('NOT_APPLICABLE');
    await expect(tech.locator(`[data-testid="fusion-row"][data-token="${v.token}"]`)).toHaveCount(
      0,
    );

    await upload(tech, v.token, 'PET', 'PET (brain)');
    await expect(tech.getByText('Fusion started', { exact: true })).toBeVisible();
    const row = tech.locator(`[data-testid="fusion-row"][data-token="${v.token}"]`);
    await expect(row).toHaveAttribute('data-status', 'READY');
    await expect(row.getByTestId('fusion-chip')).toHaveText('Fusion ready');
    await expect(row).toContainText(PATIENT.name);
    // The MRI/PET rows of Recently completed carry the same chip.
    const recentPet = tech.locator(
      `[data-testid="recent-row"][data-token="${v.token}"][data-test="PET"]`,
    );
    await expect(recentPet).toContainText('Fusion ready');

    // §17.8: the fused PNG is for doctors only.
    const img = `${API}/fusion/${v._id}/image`;
    expect((await request.get(img)).status()).toBe(401);
    expect((await request.get(img, { headers: bearer(techToken) })).status()).toBe(403);
    const ok = await request.get(img, { headers: bearer(doctorToken) });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['content-type']).toBe('image/png');
  });

  let reviewToken = '';
  await test.step('staff check in for review (T12)', async () => {
    const page = await staffCtx.newPage();
    await page.goto('/staff/checkin');
    const search = page.getByLabel('Phone or token');
    await search.fill(PATIENT.phone);
    await search.press('Enter');
    const row = page.getByTestId('checkin-row').filter({ hasText: PATIENT.name });
    await expect(row).toContainText('Reports ready');
    await row.getByRole('button', { name: 'Check in for review' }).click();
    reviewToken = (await page.getByTestId('slip-token').textContent()) ?? '';
    expect(reviewToken).toMatch(/^NR-\d{3}$/);
    await page.close();
  });

  await test.step('doctor sees MRI | PET | Fused, moves the slider, zooms', async () => {
    await apiPost(request, doctorToken, `/visits/${v._id}/call`, { reason: 'Fusion e2e review' });
    await expect(doctor.getByTestId('called-token')).toHaveText(reviewToken);
    await doctor.getByRole('button', { name: 'Start consult' }).click();
    const viewer = doctor.getByTestId('fusion-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('[data-state="ready"][data-zoom]')).toBeVisible();
    await expect(viewer.getByTestId('fusion-disclaimer')).toHaveText(
      'AI-fused image — visual aid only, not a diagnosis',
    );
    await expect(viewer).toContainText('AI · verify');

    const panels = ['mri', 'pet', 'fused'].map((k) => viewer.getByTestId(`fusion-panel-${k}`));
    for (const p of panels) {
      await expect(p).toHaveAttribute('data-state', 'ready');
      await expect.poll(() => naturalWidth(p.locator('img'))).toBeGreaterThan(0);
    }
    // Same size.
    const boxes = await Promise.all(panels.map((p) => p.locator('img').boundingBox()));
    for (const b of boxes) {
      expect(b!.width).toBeGreaterThan(150);
      expect(Math.abs(b!.width - boxes[0]!.width)).toBeLessThan(1);
      expect(Math.abs(b!.height - boxes[0]!.height)).toBeLessThan(1);
    }

    // Blend slider: 0 = MRI only, 100 = PET only.
    const slider = viewer.getByTestId('fusion-blend');
    const petLayer = viewer.getByTestId('fusion-blend-pet');
    await expect(viewer.getByTestId('fusion-panel-blend')).toHaveAttribute('data-state', 'ready');
    await expect(petLayer).toHaveCSS('opacity', '0.5');
    await slider.fill('80');
    await expect(petLayer).toHaveCSS('opacity', '0.8');
    await expect(viewer.getByTestId('fusion-blend-value')).toHaveText('MRI 20% · PET 80%');
    await slider.focus();
    await doctor.keyboard.press('Home');
    await expect(petLayer).toHaveCSS('opacity', '0');
    await expect(viewer.getByTestId('fusion-blend-value')).toHaveText('MRI 100% · PET 0%');
    await doctor.keyboard.press('ArrowRight');
    await expect(viewer.getByTestId('fusion-blend-value')).toHaveText('MRI 99% · PET 1%');
    // A real mouse drag to the right end.
    const sb = (await slider.boundingBox())!;
    await doctor.mouse.click(sb.x + sb.width - 2, sb.y + sb.height / 2);
    await expect(viewer.getByTestId('fusion-blend-value')).toHaveText('MRI 0% · PET 100%');

    // Synced zoom: one control, every panel (and the blend) gets the same transform.
    await viewer.getByRole('button', { name: 'Zoom in' }).click();
    await viewer.getByRole('button', { name: 'Zoom in' }).click();
    await expect(viewer.getByTestId('fusion-zoom')).toHaveText('2×');
    const transforms = await viewer
      .locator('[data-testid^="fusion-panel-"] img')
      .evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).style.transform));
    expect(transforms).toHaveLength(5); // MRI, PET, Fused, Blend (MRI + PET layers)
    expect(new Set(transforms).size).toBe(1);
    expect(transforms[0]).toContain('scale(2)');
    // Drag pans all panels together.
    const fusedBox = (await panels[2]!.locator('img').boundingBox())!;
    await doctor.mouse.move(fusedBox.x + fusedBox.width / 2, fusedBox.y + fusedBox.height / 2);
    await doctor.mouse.down();
    await doctor.mouse.move(fusedBox.x + fusedBox.width / 2 + 40, fusedBox.y + fusedBox.height / 2);
    await doctor.mouse.up();
    const panned = await viewer
      .locator('[data-testid^="fusion-panel-"] img')
      .evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).style.transform));
    expect(new Set(panned).size).toBe(1);
    expect(panned[0]).not.toContain('translate(0.00%, 0.00%)');
    await viewer.getByRole('button', { name: 'Reset zoom' }).click();
    await expect(viewer.getByTestId('fusion-zoom')).toHaveText('1×');

    // Technical details: collapsed, then the four metrics in plain words.
    await expect(viewer.getByTestId('fusion-details')).toHaveCount(0);
    await viewer.getByRole('button', { name: /Technical details/ }).click();
    const metrics = viewer.getByTestId('fusion-metric');
    await expect(metrics).toHaveCount(4);
    await expect(metrics.nth(0)).toContainText('Entropy (EN)');
    await expect(metrics.nth(0)).toContainText(/\d\.\d{2} bits/);
    await expect(metrics.nth(1)).toContainText('SSIM');
    await expect(metrics.nth(2)).toContainText('Mutual information (MI)');
    await expect(metrics.nth(3)).toContainText('How well edges from both scans are kept');
    await expect(viewer).toContainText('Pixel averaging (baseline)');
    await expect(viewer.getByTestId('fusion-background')).toHaveText(
      'Background outside the head set to black (threshold 10)',
    );

    // The originals are still listed with their files.
    await expect(doctor.getByTestId('review-panel').getByTestId('result-file')).toHaveCount(2);
  });

  await test.step('complete the review (frees Dr. Mehta)', async () => {
    await doctor.getByRole('button', { name: 'Complete', exact: true }).click();
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
  });
});
