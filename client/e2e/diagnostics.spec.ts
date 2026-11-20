import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, signedIn, SHOTS } from './helpers';

// Prompt 8 verification (§9, §11.4, T9/T11/T12, E16/E17/E23). Orthopaedics, Dr. Simran Gill.
//  1. The doctor orders through the Doctor View: CBC for a ROUTINE patient first, then
//     CBC + X-ray for an URGENT patient, then CBC + X-ray for a PRIORITY patient.
//  2. The technician's worklist updates live; Lab and Radiology are in §9.4 order
//     (band first, so the urgent CBC is on top although it was ordered later).
//  3. E23: a .docx and a file over 10 MB are rejected with clear messages; a PDF is not
//     accepted for an X-ray. The CBC PDF goes in by drag-and-drop, the X-ray as a PNG.
//  4. E16: between the two uploads the staff check-in is disabled ("Waiting for: X-ray").
//  5. After the last upload the patient page says "All reports ready" (T11); staff check
//     in (T12); the doctor's review screen shows both files.
//  6. E17: the PRIORITY patient's X-ray is cancelled with a reason; after the CBC upload
//     that visit also reaches reports ready.
// The test leaves no Orthopaedics patient WAITING and Dr. Gill free, so the later specs
// (staff-desk, public) still start from an empty Orthopaedics queue.

const DOCTOR = 'simran@arogya.demo';
const DOCTOR_NAME = 'Dr. Simran Gill';

const ROUTINE = {
  name: 'Baldev Raj',
  age: 44,
  gender: 'M',
  phone: '7022200001',
  chips: ['JOINT_PAIN'],
  severity: 'Mild',
  deptCode: 'O',
} as const;
const URGENT = {
  name: 'Venkatasubramanian Raghunathan', // arogya-ui §6.3 long name
  age: 36,
  gender: 'M',
  phone: '7022200002',
  chips: ['HEAD_INJURY'],
  deptCode: 'O',
} as const;
const PRIORITY = {
  name: 'Kiran Bala',
  age: 30,
  gender: 'F',
  phone: '7022200003',
  chips: ['INJURY_FALL'],
  deptCode: 'O',
} as const;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('word/doc')]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TEN_MB = 10 * 1024 * 1024;

interface Detail {
  visit: { _id: string; status: string; reviewToken?: string };
  tests: { _id: string; testKey: string; status: string; files: { path: string }[] }[];
}

async function shot(page: Page, name: string) {
  await page.bringToFront();
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

/** Call specific (API, so other specs' queues can't interfere) → Start consult (UI). */
async function callAndStart(
  request: APIRequestContext,
  doctorToken: string,
  page: Page,
  visitId: string,
  token: string,
) {
  await apiPost(request, doctorToken, `/visits/${visitId}/call`, { reason: 'Diagnostics e2e' });
  await expect(page.getByTestId('called-token')).toHaveText(token);
  await page.getByRole('button', { name: 'Start consult' }).click();
}

/** §9.2 through the Doctor View: tick tests, a note per order, Order tests (T9). */
async function orderTests(page: Page, tests: { key: string; name: string; note?: string }[]) {
  await page.getByRole('button', { name: 'Order tests' }).click();
  const dialog = page.getByRole('dialog');
  for (const x of tests) {
    await dialog.getByTestId(`order-test-${x.key}`).getByRole('checkbox').click();
    if (x.note) await dialog.getByLabel(`Note for ${x.name}`).fill(x.note);
  }
  await dialog.getByRole('button', { name: 'Order tests' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('active-empty')).toBeVisible();
}

const rowsOf = (page: Page) => page.getByTestId('worklist-row');
const rowFor = (page: Page, token: string, test: string) =>
  page.locator(`[data-testid="worklist-row"][data-token="${token}"][data-test="${test}"]`);

/** Index of each wanted row in the visible worklist (seeded rows may sit in between). */
async function order(page: Page, wanted: string[]) {
  const all = await rowsOf(page).evaluateAll((rs) =>
    rs.map((r) => `${r.getAttribute('data-token')}:${r.getAttribute('data-test')}`),
  );
  return wanted.map((w) => all.indexOf(w));
}

async function openOrder(page: Page, token: string, test: string, testName: string) {
  await page.getByRole('button', { name: `Open ${testName} for ${token}` }).click();
  const drawer = page.getByTestId('order-drawer');
  await expect(drawer).toBeVisible();
  return drawer;
}

/** A real drag-and-drop: a `drop` event carrying a DataTransfer with the file. */
async function dropFile(page: Page, name: string, mime: string, body: Buffer) {
  const dt = await page.evaluateHandle(
    ({ name, mime, bytes }) => {
      const d = new DataTransfer();
      d.items.add(new File([new Uint8Array(bytes)], name, { type: mime }));
      return d;
    },
    { name, mime, bytes: [...body] },
  );
  const zone = page.getByTestId('file-drop-zone');
  await zone.dispatchEvent('dragover', { dataTransfer: dt });
  await zone.dispatchEvent('drop', { dataTransfer: dt });
}

async function patientSees(context: BrowserContext, publicId: string, text: string) {
  const page = await context.newPage();
  await page.goto(`/p/${publicId}`);
  await expect(page.getByTestId('status-card')).toContainText(text);
  await page.close();
}

test('Diagnostics Desk: order → worklist → upload → reports ready → review; cancel', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctorToken = await apiLogin(request, DOCTOR);
  const techToken = await apiLogin(request, 'tech1@arogya.demo');

  // Dr. Gill must be free and available (other specs share the seeded day).
  const me = await apiGet<{ roster: { doctorName: string; status: string }[] }>(
    request,
    doctorToken,
    '/roster/today',
  );
  expect(me.roster.find((r) => r.doctorName === DOCTOR_NAME)?.status).toBe('AVAILABLE');

  const doctorCtx = await signedIn(browser, doctorToken);
  const techCtx = await signedIn(browser, techToken);
  const staffCtx = await signedIn(browser, staff);
  const publicCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const doctor = await doctorCtx.newPage();
  const tech = await techCtx.newPage();

  const r = (await register(request, staff, ROUTINE)).visit;
  const u = (await register(request, staff, URGENT)).visit;
  const c = (await register(request, staff, PRIORITY)).visit;

  await test.step('technician opens the desk before any order (live updates)', async () => {
    await tech.goto('/diagnostics');
    await expect(tech.getByRole('heading', { name: 'Diagnostics Desk' })).toBeVisible();
    await expect(tech.getByRole('tab', { name: /Lab/ })).toHaveAttribute('data-state', 'active');
    await expect(tech.getByTestId('fusion-panel')).toContainText('Fusion today');
  });

  await test.step('doctor orders through the Doctor View (T9)', async () => {
    await doctor.goto('/doctor');
    await expect(doctor.getByTestId('doctor-name')).toHaveText(DOCTOR_NAME);
    await callAndStart(request, doctorToken, doctor, r._id, r.token);
    await orderTests(doctor, [{ key: 'CBC', name: 'Complete Blood Count' }]);
    // The routine CBC reaches the open worklist without a reload.
    await expect(rowFor(tech, r.token, 'CBC')).toBeVisible();

    await callAndStart(request, doctorToken, doctor, u._id, u.token);
    await orderTests(doctor, [
      { key: 'CBC', name: 'Complete Blood Count', note: 'Fasting sample' },
      { key: 'XRAY', name: 'X-ray', note: 'Skull AP and lateral' },
    ]);
    await callAndStart(request, doctorToken, doctor, c._id, c.token);
    await orderTests(doctor, [
      { key: 'CBC', name: 'Complete Blood Count' },
      { key: 'XRAY', name: 'X-ray' },
    ]);
  });

  await test.step('worklists in §9.4 order, filter and search', async () => {
    await expect(rowFor(tech, u.token, 'CBC')).toBeVisible();
    await expect(rowFor(tech, c.token, 'CBC')).toBeVisible();
    const [ui, ci, ri] = await order(tech, [`${u.token}:CBC`, `${c.token}:CBC`, `${r.token}:CBC`]);
    expect(ui).toBeGreaterThanOrEqual(0);
    expect(ui).toBeLessThan(ci!); // URGENT before PRIORITY although ordered later
    expect(ci).toBeLessThan(ri!); // PRIORITY before ROUTINE
    const urgentRow = rowFor(tech, u.token, 'CBC');
    await expect(urgentRow).toContainText('Urgent');
    await expect(urgentRow).toContainText(URGENT.name);
    await expect(urgentRow).toContainText('36');
    await expect(urgentRow).toContainText('Complete Blood Count');
    await expect(urgentRow).toContainText(DOCTOR_NAME);
    await expect(urgentRow).toContainText(/\d{2}:\d{2}/);
    await expect(urgentRow).toContainText(/\d+ min/);
    // No radiology order in the Lab tab.
    await expect(rowFor(tech, u.token, 'XRAY')).toHaveCount(0);

    await tech.getByRole('tab', { name: /Radiology/ }).click();
    const [ux, cx] = await order(tech, [`${u.token}:XRAY`, `${c.token}:XRAY`]);
    expect(ux).toBeGreaterThanOrEqual(0);
    expect(ux).toBeLessThan(cx!);
    await expect(rowFor(tech, r.token, 'CBC')).toHaveCount(0);
    await shot(tech, 'diagnostics-radiology');

    await tech.getByRole('tab', { name: /Lab/ }).click();
    await tech.getByTestId('test-type-filter').click();
    await tech.getByRole('option', { name: 'Kidney Function Test' }).click();
    await expect(tech.getByText('No Kidney Function Test tests waiting')).toBeVisible();
    await tech.getByTestId('test-type-filter').click();
    await tech.getByRole('option', { name: 'Complete Blood Count' }).click();
    await expect(rowFor(tech, u.token, 'CBC')).toBeVisible();

    const search = tech.getByLabel('Search token');
    await search.fill(u.token.toLowerCase().replace('-', ''));
    await expect(rowsOf(tech)).toHaveCount(1);
    await expect(rowFor(tech, u.token, 'CBC')).toBeVisible();
    await search.fill('Z-999');
    await expect(tech.getByText('No lab tests match token “Z-999”')).toBeVisible();
    await search.fill('');
    await tech.getByTestId('test-type-filter').click();
    await tech.getByRole('option', { name: 'All lab tests' }).click();
    await shot(tech, 'diagnostics-worklist-busy');
  });

  await test.step('E23 + upload the urgent CBC by drag-and-drop', async () => {
    const drawer = await openOrder(tech, u.token, 'CBC', 'Complete Blood Count');
    await expect(drawer).toContainText(URGENT.name);
    await expect(drawer).toContainText('Complete Blood Count');
    await expect(drawer).toContainText(DOCTOR_NAME);
    await expect(drawer.getByTestId('order-note')).toHaveText('Fasting sample');
    const complete = drawer.getByRole('button', { name: 'Mark completed' });
    await expect(complete).toBeDisabled();

    const input = tech.getByTestId('file-input');
    await input.setInputFiles({
      name: 'report.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: DOCX,
    });
    const problems = drawer.getByTestId('upload-problems');
    await expect(problems).toHaveText(
      'report.docx: only PDF, JPG or PNG files are accepted for lab tests.',
    );
    await input.setInputFiles({
      name: 'scan.png',
      mimeType: 'image/png',
      buffer: Buffer.concat([PNG_HEADER, Buffer.alloc(TEN_MB + 1 - PNG_HEADER.length)]),
    });
    await expect(problems).toHaveText('scan.png is larger than 10 MB. Choose a smaller file.');
    await expect(complete).toBeDisabled();
    await shot(tech, 'diagnostics-upload-errors');

    await dropFile(tech, 'cbc-report.pdf', 'application/pdf', PDF);
    await expect(problems).toBeHidden();
    await expect(drawer.getByRole('list', { name: 'Files to upload' })).toContainText(
      'cbc-report.pdf',
    );
    await drawer.getByLabel(/Result note/).fill('Hb 13.1 g/dL');
    await shot(tech, 'diagnostics-drawer');
    await complete.click();
    await expect(drawer).toBeHidden();
    await expect(
      tech.getByText(`Complete Blood Count for ${u.token} marked completed`, { exact: true }),
    ).toBeVisible();
    await expect(rowFor(tech, u.token, 'CBC')).toHaveCount(0);
    const recent = tech.locator(`[data-testid="recent-row"][data-token="${u.token}"]`);
    await expect(recent).toContainText('Complete Blood Count');
    await expect(recent).toContainText('1');
  });

  await test.step('E16: check-in disabled while the X-ray is pending', async () => {
    const page = await staffCtx.newPage();
    await page.goto('/staff/checkin');
    const search = page.getByLabel('Phone or token');
    await search.fill(URGENT.phone);
    await search.press('Enter');
    const row = page.getByTestId('checkin-row').filter({ hasText: URGENT.name });
    await expect(row).toContainText('Waiting for: X-ray');
    await expect(row.getByRole('button', { name: 'Check in for review' })).toBeDisabled();
    await page.close();
  });

  let png = Buffer.alloc(0);
  await test.step('urgent X-ray: PDF refused, PNG accepted → reports ready (T11)', async () => {
    png = await tech.screenshot({ clip: { x: 0, y: 0, width: 120, height: 80 } });
    await tech.getByRole('tab', { name: /Radiology/ }).click();
    const drawer = await openOrder(tech, u.token, 'XRAY', 'X-ray');
    await expect(drawer.getByTestId('order-note')).toHaveText('Skull AP and lateral');
    const input = tech.getByTestId('file-input');
    await input.setInputFiles({ name: 'xray.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(drawer.getByTestId('upload-problems')).toHaveText(
      'xray.pdf: only JPG or PNG files are accepted for radiology tests.',
    );
    await input.setInputFiles({ name: 'skull-ap.png', mimeType: 'image/png', buffer: png });
    await drawer.getByRole('button', { name: 'Mark completed' }).click();
    await expect(drawer).toBeHidden();
    await expect(
      tech.locator(`[data-testid="recent-row"][data-token="${u.token}"][data-test="XRAY"]`),
    ).toBeVisible();
    await shot(tech, 'diagnostics-recent');
    await patientSees(publicCtx, u.publicId, 'All reports ready');
  });

  let reviewToken = '';
  await test.step('staff check in (T12) → review screen shows both files', async () => {
    const page = await staffCtx.newPage();
    await page.goto('/staff/checkin');
    const search = page.getByLabel('Phone or token');
    await search.fill(URGENT.phone);
    await search.press('Enter');
    const row = page.getByTestId('checkin-row').filter({ hasText: URGENT.name });
    await expect(row).toContainText('Reports ready');
    await row.getByRole('button', { name: 'Check in for review' }).click();
    reviewToken = (await page.getByTestId('slip-token').textContent()) ?? '';
    expect(reviewToken).toMatch(/^OR-\d{3}$/);
    await page.close();

    // §16 addition: the completed X-ray keeps the token it was ordered under.
    await tech.reload();
    await tech.getByRole('tab', { name: /Radiology/ }).click();
    const recent = tech.locator('[data-testid="recent-row"][data-test="XRAY"]');
    await expect(recent.and(tech.locator(`[data-token="${u.token}"]`))).toBeVisible();
    await expect(recent.and(tech.locator(`[data-token="${reviewToken}"]`))).toHaveCount(0);

    await callAndStart(request, doctorToken, doctor, u._id, reviewToken);
    const panel = doctor.getByTestId('review-panel');
    await expect(panel).toBeVisible();
    const files = panel.getByTestId('result-file');
    await expect(files).toHaveCount(2);
    await expect(files.filter({ hasText: 'cbc-report.pdf' })).toBeVisible();
    await expect(files.filter({ hasText: 'skull-ap.png' })).toBeVisible();
    await expect(panel.getByTestId('result-preview')).toBeVisible();
    await expect(panel).toContainText('Hb 13.1 g/dL');

    // §9.5: the files are behind authentication.
    const d = await apiGet<Detail>(request, staff, `/visits/${u._id}`);
    const cbc = d.tests.find((x) => x.testKey === 'CBC')!;
    const url = `${API}/files/${u._id}/${cbc._id}/${cbc.files[0]!.path}`;
    expect((await request.get(url)).status()).toBe(401);
    expect((await request.get(url, { headers: bearer(doctorToken) })).status()).toBe(200);

    // Finish the review so Dr. Gill is free and nobody waits in Orthopaedics.
    await panel.getByRole('button', { name: 'Complete', exact: true }).click();
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
  });

  await test.step('E17: cancel the X-ray with a reason → still reaches reports ready', async () => {
    const drawer = await openOrder(tech, c.token, 'XRAY', 'X-ray');
    await drawer.getByRole('button', { name: 'Cancel test' }).click();
    const confirm = drawer.getByRole('button', { name: 'Cancel test' });
    await expect(confirm).toBeDisabled();
    await drawer.getByLabel('Reason').fill('   ');
    await expect(confirm).toBeDisabled();
    await drawer.getByLabel('Reason').fill('Patient did not come');
    await confirm.click();
    await expect(drawer).toBeHidden();
    await expect(tech.getByText(`X-ray for ${c.token} cancelled`, { exact: true })).toBeVisible();
    await expect(rowFor(tech, c.token, 'XRAY')).toHaveCount(0);
    await patientSees(publicCtx, c.publicId, 'Tests ordered'); // still TESTS_PENDING (CBC open)

    await tech.getByRole('tab', { name: /Lab/ }).click();
    const lab = await openOrder(tech, c.token, 'CBC', 'Complete Blood Count');
    await tech.getByTestId('file-input').setInputFiles({
      name: 'cbc.png',
      mimeType: 'image/png',
      buffer: png,
    });
    await lab.getByRole('button', { name: 'Mark completed' }).click();
    await expect(lab).toBeHidden();
    await patientSees(publicCtx, c.publicId, 'All reports ready');
    const d = await apiGet<Detail>(request, staff, `/visits/${c._id}`);
    expect(d.visit.status).toBe('REPORTS_READY');
    expect(d.tests.map((x) => `${x.testKey}:${x.status}`).sort()).toEqual([
      'CBC:COMPLETED',
      'XRAY:CANCELLED',
    ]);
  });

  await test.step('routine CBC completes too; the Lab worklist has none of ours left', async () => {
    const drawer = await openOrder(tech, r.token, 'CBC', 'Complete Blood Count');
    await tech.getByTestId('file-input').setInputFiles({
      name: 'cbc-routine.pdf',
      mimeType: 'application/pdf',
      buffer: PDF,
    });
    await drawer.getByRole('button', { name: 'Mark completed' }).click();
    await expect(drawer).toBeHidden();
    for (const v of [r, u, c])
      await expect(rowsOf(tech).and(tech.locator(`[data-token="${v.token}"]`))).toHaveCount(0);
    await patientSees(publicCtx, r.publicId, 'All reports ready');
  });

  await Promise.all([doctorCtx.close(), techCtx.close(), staffCtx.close(), publicCtx.close()]);
});
