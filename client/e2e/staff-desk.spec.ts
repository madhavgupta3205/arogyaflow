import { expect, test, type Page } from '@playwright/test';

// Prompt 5b verification: staff1 registers a routine patient (keyboard only), a red-flag
// patient kept in the OPD with a reason, then tries a duplicate (expects the warning),
// and checks the Medicine queue order. Saves review screenshots to .shots/.

const SHOTS = '.shots';
const ROUTINE = { phone: '7011100001', name: 'Ramesh Verma', age: '34' };
const RED_FLAG = { phone: '7011100002', name: 'Gurmeet Kaur', age: '58' };

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('staff1@arogya.demo');
  await page.getByLabel('Password').fill('demo1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/staff\/register$/);
  await expect(page.getByRole('heading', { name: 'Register patient' })).toBeVisible();
}

test('login: wrong password shows the §11.1 message', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('staff1@arogya.demo');
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Invalid email or password.')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('register routine + red flag + duplicate, then the queue order', async ({ page }) => {
  await login(page);
  const form = page.getByRole('form', { name: 'Patient and symptoms' });

  // ---- 1. Routine patient, keyboard only (§11.2a: Tab order, Enter = Run triage) ----
  const started = Date.now();
  const phone = form.getByLabel('Phone');
  await expect(phone).toBeFocused();
  await page.keyboard.type(ROUTINE.phone);
  await expect(page.getByText('No patient on this phone yet')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Name')).toBeFocused();
  await page.keyboard.type(ROUTINE.name);
  await page.keyboard.press('Tab');
  await page.keyboard.type(ROUTINE.age);
  await page.keyboard.press('Tab'); // gender group
  await page.keyboard.press('Space'); // Male
  await page.keyboard.press('Tab'); // department group
  await page.keyboard.press('Space'); // General Medicine
  await page.keyboard.press('Tab'); // symptom chips (one tab stop)
  await page.keyboard.press('ArrowRight'); // Cough
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab'); // free text
  await page.keyboard.press('Tab'); // duration
  await page.keyboard.press('ArrowRight'); // <1 day
  await page.keyboard.press('ArrowRight'); // 1–3 days
  await page.keyboard.press('Tab'); // severity
  await page.keyboard.press('Space'); // Mild
  await page.keyboard.press('Tab'); // follow-up (last field)
  await expect(form.getByLabel('Follow-up visit')).toBeFocused();
  await page.keyboard.press('Enter'); // Run triage

  const result = page.getByTestId('triage-result');
  await expect(result).toBeVisible();
  await expect(result.getByTestId('suggested-band')).toHaveText('Routine');
  await expect(result.getByText('No urgency signs')).toBeVisible();
  await expect(result.getByText('High confidence')).toBeVisible();
  await expect(result.getByText('AI · verify')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/e2e-register-result@1366x768.png`, fullPage: true });
  const confirm = page.getByRole('button', { name: 'Confirm and issue token' });
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');

  const slip = page.getByTestId('slip');
  await expect(slip).toBeVisible();
  const routineToken = (await slip.getByTestId('slip-token').innerText()).trim();
  expect(routineToken).toMatch(/^M-\d{3}$/);
  const seconds = (Date.now() - started) / 1000;
  console.log(`Routine registration by keyboard: ${seconds.toFixed(1)} s (target < 60 s)`);
  expect(seconds).toBeLessThan(60);
  await expect(slip.getByTestId('slip-lane')).toHaveText('General');
  await expect(slip.locator('svg[data-qr]')).toHaveAttribute('data-qr', /\/p\/[A-Za-z0-9_-]{10}$/);
  await expect(slip).not.toContainText(/Routine|Cough|Ramesh/); // §12.3 / F7
  await expect(page.getByRole('button', { name: 'Print slip' })).toBeFocused();
  await expect(phone).toHaveValue(''); // form reset for the next patient
  await page.screenshot({ path: `${SHOTS}/e2e-register-slip@1366x768.png`, fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await slip.screenshot({ path: `${SHOTS}/e2e-slip-print.png` });
  await page.emulateMedia({ media: 'screen' });

  // ---- 2. Red-flag patient kept in the OPD with a reason (§8.9) ----
  await phone.fill(RED_FLAG.phone);
  await form.getByLabel('Name').fill(RED_FLAG.name);
  await form.getByLabel('Age').fill(RED_FLAG.age);
  await form.getByRole('radio', { name: 'Female' }).click();
  await form.getByRole('radio', { name: 'General Medicine' }).click();
  await form.getByRole('button', { name: /^Chest pain/ }).click();
  await form.getByLabel(/Complaint in the patient/).fill('seene mein dard aur pasina');
  await form.getByRole('radio', { name: 'Less than 1 day' }).click();
  await form.getByRole('radio', { name: 'Severe' }).click();
  await form.getByRole('button', { name: 'Run triage' }).click();

  const banner = page.getByRole('alert').filter({ hasText: 'Red flag: possible emergency' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Chest pain with warning signs');
  await expect(page.getByRole('button', { name: 'Confirm and issue token' })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/e2e-register-redflag@1366x768.png`, fullPage: true });
  await banner.getByRole('button', { name: 'Not an emergency — keep in OPD' }).click();
  const keep = banner.getByRole('button', { name: 'Keep in OPD' });
  await expect(keep).toBeDisabled(); // reason required
  await banner
    .getByLabel('Reason for keeping in OPD')
    .fill('Known angina, ECG normal this morning');
  await keep.click();
  await expect(page.getByText('Reason: Known angina, ECG normal this morning')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Urgent/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Confirm and issue token' }).click();
  await expect(slip).toBeVisible();
  const urgentToken = (await slip.getByTestId('slip-token').innerText()).trim();
  expect(urgentToken).not.toBe(routineToken);
  await expect(slip.getByTestId('slip-lane')).toHaveText('Urgent care');

  // ---- 3. Duplicate: the routine patient again in Medicine (§11.2a, E1) ----
  await phone.fill(ROUTINE.phone);
  await expect(form.getByLabel('Name')).toHaveValue(ROUTINE.name); // autofill
  await expect(form.getByLabel('Age')).toHaveValue(ROUTINE.age);
  await expect(page.getByTestId('last-visits')).toContainText(routineToken);
  await form.getByRole('radio', { name: 'General Medicine' }).click();
  const dup = page.getByText(`Already in queue: token ${routineToken}`);
  await expect(dup).toBeVisible();
  await expect(form.getByRole('button', { name: 'Run triage' })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/e2e-register-duplicate@1366x768.png`, fullPage: true });
  await page.getByRole('link', { name: 'Open in Queues' }).click();
  await expect(page).toHaveURL(/\/staff\/queues\?dept=M&visit=/);
  await expect(page.getByRole('dialog')).toContainText(`Token ${routineToken}`);
  await expect(page.getByRole('dialog')).toContainText(ROUTINE.name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // ---- 4. Queue order: the kept-in-OPD URGENT patient is ahead of the routine one ----
  const lane = page.getByTestId('lane-NEW');
  const rows = lane.getByTestId('queue-row');
  await expect(rows.filter({ hasText: urgentToken })).toHaveCount(1);
  await expect(rows.filter({ hasText: routineToken })).toHaveCount(1);
  const tokens = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-token')));
  expect(tokens.indexOf(urgentToken)).toBeGreaterThanOrEqual(0);
  expect(tokens.indexOf(urgentToken)).toBeLessThan(tokens.indexOf(routineToken));
  await expect(rows.filter({ hasText: urgentToken }).locator('[data-band]')).toHaveAttribute(
    'data-band',
    'URGENT',
  );
  await expect(rows.filter({ hasText: routineToken }).locator('[data-band]')).toHaveAttribute(
    'data-band',
    'ROUTINE',
  );
  await page.screenshot({ path: `${SHOTS}/e2e-queues@1366x768.png`, fullPage: true });
});

test('check-in: pending tests disabled, reports ready → review token and slip', async ({
  page,
  request,
}) => {
  const api = 'http://localhost:4000/api';
  const tokenOf = async (email: string) =>
    (
      await (
        await request.post(`${api}/auth/login`, { data: { email, password: 'demo1234' } })
      ).json()
    ).token as string;
  const staff = await tokenOf('staff1@arogya.demo');
  const doctor = await tokenOf('simran@arogya.demo'); // Orthopaedics
  const tech = await tokenOf('tech1@arogya.demo');
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  // A REPORTS_READY visit made through the real flow: register → call → order → upload.
  const input = { age: 52, chips: ['JOINT_PAIN'], duration: '>1 week', severity: 'Moderate' };
  // The token travels next to the result (required for every llmStatus, Prompt 9 review).
  const {
    previewToken,
    previewExpiresAt: _exp,
    ...preview
  } = await (
    await request.post(`${api}/triage/preview`, { headers: auth(staff), data: input })
  ).json();
  void _exp;
  const reg = await request.post(`${api}/visits`, {
    headers: auth(staff),
    data: {
      patient: { name: 'Harbhajan Lal', age: 52, gender: 'M', phone: '7011100020' },
      deptCode: 'O',
      followUp: false,
      triageInput: input,
      triageResult: preview,
      finalBand: preview.suggestedBand,
      previewToken,
    },
  });
  expect(reg.status()).toBe(201);
  const visitId = (await reg.json()).visit._id as string;
  const call = await (await request.post(`${api}/queues/next`, { headers: auth(doctor) })).json();
  expect(call.visit._id).toBe(visitId);
  await request.post(`${api}/visits/${visitId}/start`, { headers: auth(doctor) });
  const ordered = await (
    await request.post(`${api}/visits/${visitId}/order-tests`, {
      headers: auth(doctor),
      data: { tests: [{ testKey: 'XRAY' }] },
    })
  ).json();
  const up = await request.post(`${api}/tests/${ordered.orders[0]._id}/complete`, {
    headers: auth(tech),
    multipart: {
      files: {
        name: 'knee.png',
        mimeType: 'image/png',
        buffer: Buffer.concat([
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          Buffer.from('e2e'),
        ]),
      },
      resultNote: 'ok',
    },
  });
  expect(up.status()).toBe(200);

  await login(page);
  await page.getByRole('link', { name: 'Check-in' }).click();
  const search = page.getByLabel('Phone or token');

  // Seeded Kamla Devi: TESTS_PENDING with SUGAR still ordered → listed, check-in disabled.
  await search.fill('9876511001');
  await search.press('Enter');
  const kamla = page.getByTestId('checkin-row').filter({ hasText: 'Kamla Devi' });
  await expect(kamla).toContainText('Waiting for: Blood Sugar');
  await expect(kamla.getByRole('button', { name: 'Check in for review' })).toBeDisabled();

  await search.fill('7011100020');
  await search.press('Enter');
  const row = page.getByTestId('checkin-row').filter({ hasText: 'Harbhajan Lal' });
  await expect(row).toContainText('Reports ready');
  await page.screenshot({ path: `${SHOTS}/e2e-checkin-results@1366x768.png`, fullPage: true });
  await row.getByRole('button', { name: 'Check in for review' }).click();
  const slip = page.getByTestId('slip');
  await expect(slip.getByTestId('slip-token')).toHaveText(/^OR-\d{3}$/);
  await expect(slip.getByTestId('slip-lane')).toHaveText('Reports review');
  await expect(page.getByText('Preferred doctor: Dr. Simran Gill')).toBeVisible();
  await expect(page.getByText(/Reserved for them until \d{2}:\d{2}/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/e2e-checkin-slip@1366x768.png`, fullPage: true });
});
