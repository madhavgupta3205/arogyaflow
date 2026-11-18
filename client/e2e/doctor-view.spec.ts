import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

// Prompt 6 verification (§11.3). Two Medicine doctors (Anil, Harpreet) and a staff desk:
//  1. both press Call next at the same moment → different patients;
//  2. Harpreet: Not here → the patient is on the staff Missed page;
//  3. Anil: consult (masked phone, triage, history, prefill, change band) → order MRI + PET
//     (chief complaint, notes and advice saved); the tests are completed and checked in
//     through the API → the review is "Yours" → Call specific → the review screen shows
//     the files, history and summary slot → Order more tests (CBC) → second review shows
//     the first review read-only → Refer to Neurology (review notes appended, dated);
//  4. Anil: a NEW-lane consult → Complete saves the notes;
//  5. Harpreet: Refer to Neurology → in the Neurology queue with the original arrival time;
//  6. Harpreet: Break → Call next is disabled.
// Saves the review screenshots to .shots/ (1366×768).

const API = 'http://localhost:4000/api';
const WAITING = 6; // PATIENTS + LONG_NAME
const SHOTS = '.shots';
const PASSWORD = 'demo1234';

// Seeded returning patients (server/src/seed/data/returningPatients.ts): every one of them
// has past visits, so whichever patient a doctor gets has a history to expand.
const PATIENTS = [
  { name: 'Sunil Kumar', age: 41, gender: 'M', phone: '9876500001', chips: ['FEVER', 'COUGH'] },
  { name: 'Pooja Rani', age: 29, gender: 'F', phone: '9876500002', chips: ['STOMACH_PAIN'] },
  { name: 'Ram Prasad', age: 68, gender: 'M', phone: '9876500003', chips: ['HEADACHE'] },
  { name: 'Anjali Sharma', age: 35, gender: 'F', phone: '9876500004', chips: ['COUGH'] },
  { name: 'Mohd. Irfan', age: 47, gender: 'M', phone: '9876500005', chips: ['JOINT_PAIN'] },
] as const;

// arogya-ui §6.3: a long name in the queue. ROUTINE (mild rash), so it stays last in the
// New lane and is never called in this test.
const LONG_NAME = {
  name: 'Venkatasubramanian Raghunathan',
  age: 52,
  gender: 'M',
  phone: '7012200099',
  chips: ['SKIN_RASH'],
  severity: 'Mild',
} as const;

type Reg = {
  name: string;
  age: number;
  gender: string;
  phone: string;
  chips: readonly string[];
  severity?: string;
};

/** Full-page capture with the page in front and animations finished (no mid-fade frames). */
async function shot(page: Page, name: string) {
  await page.bringToFront();
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

async function apiLogin(request: APIRequestContext, email: string): Promise<string> {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { token: string }).token;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function apiGet<T>(request: APIRequestContext, token: string, path: string): Promise<T> {
  const r = await request.get(`${API}${path}`, { headers: bearer(token) });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

async function apiPost<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: object = {},
): Promise<T> {
  const r = await request.post(`${API}${path}`, { headers: bearer(token), data });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

async function register(request: APIRequestContext, staff: string, p: Reg) {
  const triageInput = {
    age: p.age,
    chips: [...p.chips],
    duration: '1–3 days',
    severity: p.severity ?? 'Moderate',
  };
  const triageResult = await apiPost<{ suggestedBand: string }>(
    request,
    staff,
    '/triage/preview',
    triageInput,
  );
  return apiPost<{ visit: { _id: string; token: string } }>(request, staff, '/visits', {
    patient: { name: p.name, age: p.age, gender: p.gender, phone: p.phone },
    deptCode: 'M',
    followUp: false,
    triageInput,
    triageResult,
    finalBand: triageResult.suggestedBand,
  });
}

/** A browser context already signed in (JWT in localStorage, as the login page does). */
async function signedIn(browser: Browser, token: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript((t) => window.localStorage.setItem('arogya.token', t), token);
  return ctx;
}

async function openDoctor(page: Page, name: string) {
  await page.goto('/doctor');
  await expect(page.getByTestId('doctor-name')).toHaveText(name);
}

const callNext = (page: Page) => page.getByTestId('call-next');

/** Toasts sit top-right under the 52 px top bar and never cover the action bar. */
async function expectToastClearOfActions(page: Page) {
  const toast = page
    .getByRole('region', { name: /Notification/ })
    .locator('li')
    .first();
  await expect(toast).toBeVisible();
  const box = (await toast.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(52);
  const bar = await page.getByTestId('action-bar').boundingBox();
  if (bar) expect(box.y + box.height).toBeLessThan(bar.y);
  const viewport = page.viewportSize()!;
  expect(box.x + box.width).toBeGreaterThan(viewport.width - 40); // right-aligned
}

/** Upload a PNG result for each still-ORDERED test of a visit, then check it in (API). */
async function completeTestsAndCheckIn(
  request: APIRequestContext,
  staff: string,
  tech: string,
  visitId: string,
  png: Buffer,
): Promise<string> {
  const d = await apiGet<Detail>(request, staff, `/visits/${visitId}`);
  for (const order of d.tests.filter((x) => x.status === 'ORDERED')) {
    const r = await request.post(`${API}/tests/${order._id}/complete`, {
      headers: bearer(tech),
      multipart: {
        files: { name: `${order.testKey.toLowerCase()}.png`, mimeType: 'image/png', buffer: png },
        resultNote: `${order.testKey} reported`,
      },
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  const checkIn = await apiPost<{ visit: { reviewToken: string } }>(
    request,
    staff,
    `/visits/${visitId}/check-in`,
  );
  return checkIn.visit.reviewToken;
}

/** Row menu → Call specific (reason) → Start consult. */
async function callSpecificAndStart(page: Page, token: string, reason: string) {
  const row = page.getByTestId('doctor-lane-REVIEW').locator(`[data-token="${token}"]`);
  await row.getByRole('button', { name: `Actions for ${token}` }).click();
  await page.getByRole('menuitem', { name: 'Call this patient…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill(reason);
  await dialog.getByRole('button', { name: 'Call patient' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('called-token')).toHaveText(token);
  await page.getByRole('button', { name: 'Start consult' }).click();
}
const counter = (page: Page, key: string) => page.locator(`[data-counter="${key}"] dd`);

interface RosterRow {
  doctorId: string;
  doctorName: string;
  currentVisitId: string | null;
}
interface Detail {
  visit: {
    _id: string;
    arrivalAt: string;
    consult?: { chiefComplaint?: string; notes?: string; advice?: string };
    review?: { notes?: string; advice?: string };
    status: string;
  };
  patient: { phone: string; name: string };
  tests: { _id: string; testKey: string; status: string }[];
}

async function activeVisitOf(request: APIRequestContext, staff: string, doctorName: string) {
  const { roster } = await apiGet<{ roster: RosterRow[] }>(request, staff, '/roster/today');
  return roster.find((r) => r.doctorName === doctorName)?.currentVisitId ?? null;
}

test('Doctor View: race, consult → tests → review, not here, refer, break', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const tech = await apiLogin(request, 'tech1@arogya.demo');
  const anilCtx = await signedIn(browser, await apiLogin(request, 'anil@arogya.demo'));
  const harpCtx = await signedIn(browser, await apiLogin(request, 'harpreet@arogya.demo'));
  const staffCtx = await signedIn(browser, staff);
  const anil = await anilCtx.newPage();
  const harp = await harpCtx.newPage();
  const desk = await staffCtx.newPage();

  await test.step('empty state', async () => {
    await openDoctor(anil, 'Dr. Anil Sharma');
    await expect(anil.getByTestId('doctor-place')).toHaveText('General Medicine · Room 101');
    await expect(anil.getByText('No active patient — click Call next.')).toBeVisible();
    await expect(anil.getByText('No new patients waiting in General Medicine')).toBeVisible();
    await shot(anil, 'doctor-empty');
  });

  await test.step('register five returning patients (API)', async () => {
    for (const p of PATIENTS) await register(request, staff, p);
    await register(request, staff, LONG_NAME);
    // Live update over the dept:M socket room: no reload.
    await expect(anil.getByTestId('doctor-lane-NEW').getByTestId('doctor-queue-row')).toHaveCount(
      WAITING,
    );
    await expect(counter(anil, 'newWaiting')).toHaveText(String(WAITING));
    await expect(
      anil.getByTestId('doctor-lane-NEW').getByTestId('doctor-queue-row').last(),
    ).toContainText(LONG_NAME.name);
    await shot(anil, 'doctor-queue');
  });

  let anilToken = '';
  let harpToken = '';
  await test.step('two doctors press Call next at the same moment → different patients', async () => {
    await openDoctor(harp, 'Dr. Harpreet Kaur');
    await expect(harp.getByTestId('doctor-lane-NEW').getByTestId('doctor-queue-row')).toHaveCount(
      WAITING,
    );
    await Promise.all([callNext(anil).click(), callNext(harp).click()]);
    await expect(anil.getByTestId('called-panel')).toBeVisible();
    await expect(harp.getByTestId('called-panel')).toBeVisible();
    anilToken = (await anil.getByTestId('called-token').textContent()) ?? '';
    harpToken = (await harp.getByTestId('called-token').textContent()) ?? '';
    expect(anilToken).toMatch(/^M-\d{3}$/);
    expect(harpToken).toMatch(/^M-\d{3}$/);
    expect(anilToken).not.toBe(harpToken);
    const a = await activeVisitOf(request, staff, 'Dr. Anil Sharma');
    const h = await activeVisitOf(request, staff, 'Dr. Harpreet Kaur');
    expect(a && h && a !== h).toBe(true);
    // Both called patients left the New lane on both screens.
    await expect(anil.getByTestId('doctor-lane-NEW').getByTestId('doctor-queue-row')).toHaveCount(
      WAITING - 2,
    );
  });

  await test.step('CALLED state', async () => {
    const called = anil.getByTestId('called-panel');
    await expect(called.getByText('Room 101')).toBeVisible();
    await expect(called.getByTestId('elapsed-timer')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(callNext(anil)).toBeDisabled();
    await expect(anil.getByText('Finish the current patient first.')).toBeVisible();
    await shot(anil, 'doctor-called');
  });

  await test.step('Not here → staff Missed page', async () => {
    await harp.getByRole('button', { name: 'Not here' }).click();
    await expect(harp.getByTestId('active-empty')).toBeVisible();
    await desk.goto('/staff/missed');
    await expect(desk.getByTestId('missed-row').filter({ hasText: harpToken })).toBeVisible();
  });

  let anilVisitId = '';
  await test.step('consult screen', async () => {
    anilVisitId = (await activeVisitOf(request, staff, 'Dr. Anil Sharma'))!;
    const detail = await apiGet<Detail>(request, staff, `/visits/${anilVisitId}`);
    await anil.getByRole('button', { name: 'Start consult' }).click();
    const panel = anil.getByTestId('consult-panel');
    await expect(panel).toBeVisible();
    // Header: masked phone, never the full number.
    await expect(panel.getByTestId('masked-phone')).toHaveText(
      `Phone ••••••${detail.patient.phone.slice(-4)}`,
    );
    await expect(anil.locator('body')).not.toContainText(detail.patient.phone);
    // Triage card.
    const triage = panel.getByTestId('triage-card');
    await expect(triage.getByText('Reasons')).toBeVisible();
    await expect(triage.getByText('Duration')).toBeVisible();
    await expect(triage.getByText('1–3 days')).toBeVisible();
    await expect(triage.getByTestId('band-note')).toHaveText('As suggested');
    // Labelled empty slot for the case summary (neutral wording).
    await expect(panel.getByTestId('slot-summary')).toContainText(
      'Case history summary appears here',
    );
    await expect(anil.locator('body')).not.toContainText('Prompt');
    // History: click to expand shows the advice.
    const first = panel.getByTestId('history-item').first();
    await expect(first).toBeVisible();
    await first.getByRole('button').click();
    await expect(first.getByText('Advice', { exact: true })).toBeVisible();
    // Chief complaint prefilled from triage.
    const chief = panel.getByLabel('Chief complaint');
    await expect(chief).not.toHaveValue('');
    await panel.getByLabel('Clinical notes').fill('Chest clear. Needs imaging.');
    await panel.getByLabel('Advice / prescription').fill('Avoid exertion.');
    await panel.getByTestId('patient-header').scrollIntoViewIfNeeded();
    await shot(anil, 'doctor-consult');
  });

  await test.step('change band (reason)', async () => {
    await anil.getByRole('button', { name: 'Change band' }).click();
    const dialog = anil.getByRole('dialog');
    await dialog.getByRole('radio', { name: /Urgent/ }).click();
    await dialog.getByRole('combobox').click();
    await anil.getByRole('option', { name: 'Clinical judgement' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(anil.getByTestId('patient-header').locator('[data-band="URGENT"]')).toBeVisible();
    // A doctor's change is not "Changed by staff": neutral wording, no staff reason.
    const note = anil.getByTestId('triage-card').getByTestId('band-note');
    await expect(note).toContainText('Band now Urgent');
    await expect(anil.getByTestId('triage-card')).not.toContainText('Changed by staff');
    await expectToastClearOfActions(anil);
  });

  await test.step('order MRI + PET', async () => {
    await anil.getByRole('button', { name: 'Order tests' }).click();
    const dialog = anil.getByRole('dialog');
    await expect(dialog.getByLabel('Clinical notes')).toHaveValue(/Chest clear\. Needs imaging\./);
    await dialog.getByRole('button', { name: 'Order tests' }).click();
    await expect(dialog.getByText('Pick at least one test.')).toBeVisible();
    await dialog.getByTestId('order-test-MRI').getByRole('checkbox').click();
    await dialog.getByTestId('order-test-PET').getByRole('checkbox').click();
    await dialog.getByLabel('Note for MRI (brain)').fill('Plain + contrast');
    await shot(anil, 'doctor-order-tests');
    await dialog.getByRole('button', { name: 'Order tests' }).click();
    await expect(dialog).toBeHidden();
    await expect(anil.getByTestId('active-empty')).toBeVisible();
    await expect(counter(anil, 'seenToday')).toHaveText('1');
    const d = await apiGet<Detail>(request, staff, `/visits/${anilVisitId}`);
    expect(d.visit.status).toBe('TESTS_PENDING');
    expect(d.tests.map((x) => x.testKey).sort()).toEqual(['MRI', 'PET']);
    // Order tests saves what was typed on the consult screen.
    expect(d.visit.consult?.chiefComplaint).toBeTruthy();
    expect(d.visit.consult?.notes).toBe('Chest clear. Needs imaging.');
    expect(d.visit.consult?.advice).toBe('Avoid exertion.');
  });

  let reviewToken = '';
  let png = Buffer.alloc(0);
  await test.step('complete both tests + check in (API) → review is "Yours"', async () => {
    // A real PNG so the preview renders.
    png = await anil.screenshot({ clip: { x: 0, y: 0, width: 96, height: 64 } });
    reviewToken = await completeTestsAndCheckIn(request, staff, tech, anilVisitId, png);
    expect(reviewToken).toMatch(/^MR-\d{3}$/);
    const row = anil.getByTestId('doctor-lane-REVIEW').locator(`[data-token="${reviewToken}"]`);
    await expect(row).toHaveAttribute('data-yours', 'true');
    await expect(row.getByTestId('yours-chip')).toHaveText('Yours');
    await expect(counter(anil, 'reviewWaiting')).toHaveText('1');
    // Harpreet sees the same review without "Yours" (reserved for Anil).
    const other = harp.getByTestId('doctor-lane-REVIEW').locator(`[data-token="${reviewToken}"]`);
    await expect(other).toContainText('Reserved for Dr. Anil Sharma');
    await expect(other.getByTestId('yours-chip')).toHaveCount(0);
  });

  await test.step('Call specific (reason) → review screen → Order more tests', async () => {
    // §7.5 interleave would make Call next pick a NEW patient while the New lane has
    // patients, so the review is called with Call specific.
    const row = anil.getByTestId('doctor-lane-REVIEW').locator(`[data-token="${reviewToken}"]`);
    await row.getByRole('button', { name: `Actions for ${reviewToken}` }).click();
    await anil.getByRole('menuitem', { name: 'Call this patient…' }).click();
    const dialog = anil.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('abc');
    await dialog.getByRole('button', { name: 'Call patient' }).click();
    await expect(dialog.getByText('Write at least 5 characters.')).toBeVisible();
    await dialog.getByLabel('Reason').fill('Reports ready, my review');
    await dialog.getByRole('button', { name: 'Call patient' }).click();
    await expect(dialog).toBeHidden();
    await expect(anil.getByTestId('called-token')).toHaveText(reviewToken);
    await anil.getByRole('button', { name: 'Start consult' }).click();
    const panel = anil.getByTestId('review-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('first-consult')).toContainText('Chest clear. Needs imaging.');
    await expect(panel.getByTestId('earlier-reviews')).toHaveCount(0);
    await expect(panel.getByTestId('review-test')).toHaveCount(2);
    await expect(panel.getByTestId('result-file')).toHaveCount(2);
    await expect(panel.getByTestId('result-preview')).toHaveCount(2);
    for (const img of await panel.getByTestId('result-preview').all()) {
      await expect
        .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(panel.getByText('Note: Plain + contrast')).toBeVisible();
    await expect(panel.getByTestId('slot-fusion')).toContainText(
      'Fused MRI + PET view appears here for neuro reviews',
    );
    // §8A.2: case summary slot + History on the review screen too.
    await expect(panel.getByTestId('slot-summary')).toContainText(
      'Case history summary appears here',
    );
    const hist = panel.getByTestId('history-item').first();
    await expect(hist).toBeVisible();
    await hist.getByRole('button').click();
    await expect(hist.getByText('Advice', { exact: true })).toBeVisible();
    await expect(anil.locator('body')).not.toContainText('Prompt');
    await expect(panel.getByRole('button', { name: 'Refer' })).toBeVisible();
    await panel.getByLabel('Review notes').fill('MRI and PET normal.');
    await panel.getByLabel('Advice / prescription').fill('Check blood count.');
    await panel.getByTestId('patient-header').scrollIntoViewIfNeeded();
    await shot(anil, 'doctor-review');

    await panel.getByRole('button', { name: 'Order more tests' }).click();
    const order = anil.getByRole('dialog');
    await expect(order.getByLabel('Review notes')).toHaveValue('MRI and PET normal.');
    await order.getByTestId('order-test-CBC').getByRole('checkbox').click();
    await order.getByRole('button', { name: 'Order tests' }).click();
    await expect(order).toBeHidden();
    await expect(anil.getByTestId('active-empty')).toBeVisible();
    await expect(counter(anil, 'seenToday')).toHaveText('2');
    const d = await apiGet<Detail>(request, staff, `/visits/${anilVisitId}`);
    expect(d.visit.status).toBe('TESTS_PENDING');
    expect(d.visit.review?.notes).toMatch(
      /^Review — \d{1,2} \w{3}, \d{2}:\d{2}\nMRI and PET normal\.$/,
    );
    expect(d.visit.review?.advice).toMatch(/\nCheck blood count\.$/);
  });

  await test.step('second review: earlier review read-only → Refer appends a dated entry', async () => {
    reviewToken = await completeTestsAndCheckIn(request, staff, tech, anilVisitId, png);
    await callSpecificAndStart(anil, reviewToken, 'CBC back, my review');
    const panel = anil.getByTestId('review-panel');
    await expect(panel).toBeVisible();
    const earlier = panel.getByTestId('earlier-reviews');
    await expect(earlier).toContainText('MRI and PET normal.');
    await expect(earlier).toContainText('Check blood count.');
    await expect(earlier).toContainText(/Review — \d{1,2} \w{3}, \d{2}:\d{2}/);
    await expect(panel.getByTestId('review-test')).toHaveCount(3);
    await expect(panel.getByLabel('Review notes')).toHaveValue('');
    await panel.getByLabel('Review notes').fill('CBC normal. Neuro opinion needed.');
    await panel.getByTestId('earlier-reviews').scrollIntoViewIfNeeded();
    await shot(anil, 'doctor-review-second');

    await panel.getByRole('button', { name: 'Refer' }).click();
    const dialog = anil.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Neurology' }).click();
    await dialog.getByLabel('Note for the next doctor').fill('Please review headache.');
    await dialog.getByRole('button', { name: 'Refer' }).click();
    await expect(dialog).toBeHidden();
    await expect(anil.getByTestId('active-empty')).toBeVisible();
    await expect(counter(anil, 'seenToday')).toHaveText('3');
    const d = await apiGet<Detail>(request, staff, `/visits/${anilVisitId}`);
    expect(d.visit.status).toBe('COMPLETED');
    const entries = d.visit.review?.notes?.split('\n\n') ?? [];
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatch(/MRI and PET normal\.$/);
    expect(entries[1]).toMatch(/^Review — .*\nCBC normal\. Neuro opinion needed\.$/);
    expect(d.visit.review?.advice).toMatch(/Check blood count\.$/); // kept, nothing new typed
  });

  await test.step('NEW-lane consult → Complete saves the notes', async () => {
    await callNext(anil).click();
    await anil.getByRole('button', { name: 'Start consult' }).click();
    const panel = anil.getByTestId('consult-panel');
    await panel.getByLabel('Advice / prescription').fill('Rest and fluids.');
    const id = (await activeVisitOf(request, staff, 'Dr. Anil Sharma'))!;
    await panel.getByRole('button', { name: 'Complete' }).click();
    await expect(anil.getByTestId('active-empty')).toBeVisible();
    const d = await apiGet<Detail>(request, staff, `/visits/${id}`);
    expect(d.visit.status).toBe('COMPLETED');
    expect(d.visit.consult?.advice).toBe('Rest and fluids.');
    expect(d.visit.consult?.chiefComplaint).toBeTruthy();
  });

  await test.step('Refer to Neurology keeps the original arrival time', async () => {
    await callNext(harp).click();
    await harp.getByRole('button', { name: 'Start consult' }).click();
    const id = (await activeVisitOf(request, staff, 'Dr. Harpreet Kaur'))!;
    const original = await apiGet<Detail>(request, staff, `/visits/${id}`);
    await harp.getByTestId('consult-panel').getByLabel('Clinical notes').fill('Headache 2 weeks.');
    await harp.getByRole('button', { name: 'Refer' }).click();
    const dialog = harp.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Refer' }).click();
    await expect(dialog.getByText('Pick a department.')).toBeVisible();
    await expect(dialog.getByText('Write a note for the next doctor.')).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'General Medicine' })).toHaveCount(0);
    await dialog.getByRole('radio', { name: 'Neurology' }).click();
    await dialog.getByLabel('Note for the next doctor').fill('Recurring headache, please assess.');
    await shot(harp, 'doctor-refer');
    await dialog.getByRole('button', { name: 'Refer' }).click();
    await expect(dialog).toBeHidden();
    await expect(harp.getByTestId('active-empty')).toBeVisible();

    const n = await apiGet<{
      newLane: { token: string; arrivalAt: string; tags: string[]; patient: { name: string } }[];
    }>(request, staff, '/queues/N');
    const referred = n.newLane.find((r) => r.patient.name === original.patient.name);
    expect(referred, 'referral in the Neurology New lane').toBeTruthy();
    expect(referred!.tags).toContain('REFERRAL');
    const after = await apiGet<Detail>(request, staff, `/visits/${id}`);
    expect(after.visit.consult?.notes).toBe('Headache 2 weeks.');
    expect(after.visit.consult?.chiefComplaint).toBeTruthy();
    expect(new Date(referred!.arrivalAt).getTime()).toBe(
      new Date(original.visit.arrivalAt).getTime(),
    );
    await desk.goto('/staff/queues?dept=N');
    await expect(
      desk.getByTestId('lane-NEW').locator(`[data-token="${referred!.token}"]`),
    ).toBeVisible();
  });

  await test.step('Break → Call next disabled', async () => {
    await harp.getByRole('radio', { name: 'Break' }).click();
    await expect(harp.getByRole('radio', { name: 'Break' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(callNext(harp)).toBeDisabled();
    await expect(harp.getByText('You are on break. Set Available to call patients.')).toBeVisible();
    // Back to work: enabled again.
    await harp.getByRole('radio', { name: 'Available' }).click();
    await expect(callNext(harp)).toBeEnabled();
  });

  await Promise.all([anilCtx.close(), harpCtx.close(), staffCtx.close()]);
});
