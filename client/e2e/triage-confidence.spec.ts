import { expect, test, type Page } from '@playwright/test';
import { SHOTS, apiLogin, signedIn } from './helpers';

// Prompt 9: Staff Desk §8.8 confidence behaviour and the signed preview.
// The server runs with LLM_MODE=off (deterministic). LOW and MEDIUM come from the real
// server; the LLM states (OK with a summary, FAILED) and an expired token are mocked with
// page.route so the e2e never depends on Ollama.

type Patient = { phone: string; name: string; age: string };

async function fill(page: Page, p: Patient, chips: RegExp[], text?: string) {
  const form = page.getByRole('form', { name: 'Patient and symptoms' });
  await form.getByLabel('Phone').fill(p.phone);
  await expect(page.getByText('No patient on this phone yet')).toBeVisible();
  await form.getByLabel('Name').fill(p.name);
  await form.getByLabel('Age').fill(p.age);
  await form.getByRole('radio', { name: 'Female' }).click();
  await form.getByRole('radio', { name: 'General Medicine' }).click();
  for (const c of chips) await form.getByRole('button', { name: c }).click();
  if (text) await form.getByLabel(/Complaint in the patient/).fill(text);
  await form.getByRole('radio', { name: '1–3 days' }).click();
  await form.getByRole('radio', { name: 'Mild' }).click();
  await form.getByRole('button', { name: 'Run triage' }).click();
  const result = page.getByTestId('triage-result');
  await expect(result).toBeVisible();
  return result;
}

const checked = (page: Page) =>
  page.getByTestId('triage-result').locator('[role="radio"][aria-checked="true"]');

test('§8.8: LOW preselects no band and needs a choice; MEDIUM shows "Check symptoms"', async ({
  browser,
  request,
}) => {
  const ctx = await signedIn(browser, await apiLogin(request, 'staff1@arogya.demo'));
  const page = await ctx.newPage();
  await page.goto('/staff/register');

  // ---- LOW: only the OTHER chip → "Nurse please check", nothing preselected (AC5) ----
  const low = await fill(
    page,
    { phone: '7011100091', name: 'Venkatasubramanian Raghunathan', age: '47' },
    [/^Other/],
  );
  await expect(low.getByText('Low confidence', { exact: true })).toBeVisible();
  await expect(low.getByText('Nurse please check')).toBeVisible();
  await expect(checked(page)).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/e2e-triage-low@1366x768.png`, fullPage: true });
  await page.getByRole('button', { name: 'Confirm and issue token' }).click();
  await expect(low.getByText('Choose a band.')).toBeVisible();
  await expect(low.getByRole('radio', { name: /Urgent/ })).toBeFocused();
  await expect(page.getByTestId('slip')).toHaveCount(0);
  // Picking the suggested band (Routine) needs no reason.
  await low.getByRole('radio', { name: /Routine/ }).click();
  await expect(low.getByText('Choose a band.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm and issue token' }).click();
  await expect(page.getByTestId('slip')).toBeVisible();

  // ---- MEDIUM: chip + free text with the LLM off → preselected + amber hint ----
  await page.getByRole('button', { name: 'Next patient' }).click();
  const medium = await fill(
    page,
    { phone: '7011100092', name: 'Sunita Rani', age: '36' },
    [/^Cough/],
    'bukhar bhi hai',
  );
  await expect(medium.getByText('Medium confidence', { exact: true })).toBeVisible();
  const hint = medium.getByTestId('check-symptoms');
  await expect(hint).toContainText('Check symptoms');
  await expect(hint).toContainText('Found: Fever, Cough.');
  await expect(checked(page)).toHaveAttribute('data-band', 'PRIORITY');
  await page.screenshot({ path: `${SHOTS}/e2e-triage-medium@1366x768.png`, fullPage: true });
  await ctx.close();
});

test('LLM states (mocked): OK with summary and token sent back; FAILED note; expired → run again', async ({
  browser,
  request,
}) => {
  const ctx = await signedIn(browser, await apiLogin(request, 'staff1@arogya.demo'));
  const page = await ctx.newPage();
  const base = {
    age: 52,
    chips: ['FEVER'],
    freeText: 'bukhar hai, sar bhaari aur ghoomta hai',
    duration: '1–3 days',
    severity: 'Mild',
    redFlags: [],
    suggestedBand: 'PRIORITY',
    ms: 1840,
    previewExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  };
  let preview: Record<string, unknown> = {
    ...base,
    symptoms: ['FEVER', 'DIZZINESS'],
    reasons: ['Fever', 'Neurological symptom'],
    confidence: 'HIGH',
    llmStatus: 'OK',
    summaryEn: 'Fever for two days with heaviness of the head and dizziness',
    previewToken: 'signed.token-1',
  };
  await page.route('**/api/triage/preview', (r) => r.fulfill({ json: preview }));
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/visits', (r) => {
    sent.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({
      status: 400,
      json: { error: { code: 'TRIAGE_EXPIRED', message: 'The triage preview has expired' } },
    });
  });
  await page.goto('/staff/register');

  const p = { phone: '7011100093', name: 'Harpreet Kaur', age: '52' };
  const ok = await fill(page, p, [/^Fever/], base.freeText);
  await expect(ok.getByText('High confidence', { exact: true })).toBeVisible();
  await expect(ok.getByText(base.freeText)).toHaveCount(0);
  await expect(
    ok.getByText('Fever for two days with heaviness of the head and dizziness'),
  ).toBeVisible();
  await expect(ok.getByText('AI suggestion')).toBeVisible();
  await expect(ok.getByText(/AI fallback used/)).toHaveCount(0);
  await expect(checked(page)).toHaveAttribute('data-band', 'PRIORITY');
  await page.screenshot({ path: `${SHOTS}/e2e-triage-ok-high@1366x768.png`, fullPage: true });

  // Confirm: the token travels next to the result, not inside it. The (mocked) server
  // says the preview expired → stale result, Confirm disabled until triage runs again.
  const confirm = page.getByRole('button', { name: 'Confirm and issue token' });
  await confirm.click();
  await expect(ok.getByText('This triage result has expired. Run triage again.')).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(sent[0]).toMatchObject({ previewToken: 'signed.token-1', finalBand: 'PRIORITY' });
  expect(sent[0]!.triageResult).not.toHaveProperty('previewToken');
  expect(sent[0]!.triageResult).not.toHaveProperty('previewExpiresAt');
  expect(sent[0]!.triageResult).toMatchObject({
    llmStatus: 'OK',
    symptoms: ['FEVER', 'DIZZINESS'],
  });
  await page.screenshot({ path: `${SHOTS}/e2e-triage-expired@1366x768.png`, fullPage: true });

  // Run triage again: this time the LLM failed → rules only, "AI fallback used".
  preview = {
    ...base,
    symptoms: ['FEVER'],
    reasons: ['Fever'],
    confidence: 'MEDIUM',
    llmStatus: 'FAILED',
    previewToken: 'signed.token-2',
  };
  await page.getByRole('button', { name: 'Run triage' }).click();
  const failed = page.getByTestId('triage-result');
  await expect(
    failed.getByText('AI fallback used: the rules alone decided this result.'),
  ).toBeVisible();
  await expect(failed.getByText(/has expired/)).toHaveCount(0);
  await expect(failed.getByText('Summary')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Confirm and issue token' })).toBeEnabled();
  await page.screenshot({ path: `${SHOTS}/e2e-triage-failed@1366x768.png`, fullPage: true });
  await ctx.close();
});
