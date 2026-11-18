import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, type Reg } from './helpers';

// Prompt 7 verification (§11.5, §11.6, §13 F6, §14, E25/E26/E28), against the real
// server + client. Orthopaedics + Dr. Vikram Verma (Room 202), whom no other spec uses.
//  1. register two patients; the second one's page shows "ahead" and it drops live when
//     the first is called (F4, dept room);
//  2. call the second → the CALLED alert is up within 1 s; the TV shows it in Now calling,
//     highlighted; consult → refer to Neurology → the open page follows to the new visit
//     and the old link redirects (E26);
//  3. the language toggle survives a reload;
//  4. the TV page and /api/public/tv carry no patient names, phones, bands or symptoms;
//  5. /rules in English and Hindi;
//  6. Enable sound is shown until clicked (E28);
//  7. socket loss → "Reconnecting…", and a change made meanwhile shows after reconnect (E25).

const en = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../src/i18n/en.json'), 'utf8'),
) as { chips: Record<string, string> };

const DOCTOR = 'vikram@arogya.demo';
const PHONE = { width: 390, height: 844 };
const TV = { width: 1920, height: 1080 };

const A: Reg = {
  name: 'Balwinder Kaur',
  age: 44,
  gender: 'F',
  phone: '7033300001',
  chips: ['JOINT_PAIN'],
  deptCode: 'O',
};
const B: Reg = {
  name: 'Gurdeep Sandhu',
  age: 39,
  gender: 'M',
  phone: '7033300002',
  chips: ['JOINT_PAIN'],
  deptCode: 'O',
};
const C: Reg = {
  name: 'Paramjit Dhillon',
  age: 50,
  gender: 'M',
  phone: '7033300003',
  chips: ['BACK_PAIN'],
  deptCode: 'O',
};

const aheadOf = async (page: Page) =>
  Number(((await page.getByTestId('patient-ahead').textContent()) ?? '').match(/\d+/)?.[0] ?? 0);

async function callSpecific(request: APIRequestContext, doctor: string, visitId: string) {
  return apiPost(request, doctor, `/visits/${visitId}/call`, { reason: 'e2e public page check' });
}

test.describe.configure({ mode: 'serial' });

test('patient page: live ahead, CALLED alert ≤ 1 s, TV Now calling, referral redirect', async ({
  browser,
  request,
}) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctor = await apiLogin(request, DOCTOR);
  const a = await register(request, staff, A);
  const b = await register(request, staff, B);

  const phone = await browser.newContext({ viewport: PHONE });
  const page = await phone.newPage();
  await page.goto(`/p/${b.visit.publicId}`);
  await expect(page.getByTestId('patient-token')).toHaveText(b.visit.token);
  await expect(page.getByTestId('status-card')).toHaveAttribute('data-kind', 'WAITING');
  const before = await aheadOf(page);
  expect(before).toBeGreaterThanOrEqual(1);

  const tvCtx = await browser.newContext({ viewport: TV });
  const tv = await tvCtx.newPage();
  await tv.goto('/tv?dept=O');
  await expect(tv.getByTestId('tv-col-O')).toBeVisible();
  await expect(tv.getByTestId('tv-col-M')).toHaveCount(0); // ?dept filter

  await test.step('F4: ahead drops live when someone in front is called', async () => {
    await callSpecific(request, doctor, a.visit._id);
    await expect.poll(() => aheadOf(page), { timeout: 5000 }).toBe(before - 1);
    // Vikram sends A away so he is free again.
    await apiPost(request, doctor, `/visits/${a.visit._id}/not-here`);
  });

  await test.step('CALLED alert within 1 s; TV shows the call, highlighted', async () => {
    await callSpecific(request, doctor, b.visit._id);
    await expect(page.getByTestId('called-alert')).toBeVisible({ timeout: 1000 });
    await expect(page.getByTestId('called-alert')).toContainText('Go to Room 202 now');
    const now = tv.getByTestId('tv-now-O');
    await expect(now).toContainText(b.visit.token);
    await expect(now).toContainText('Room 202');
    await expect(now).toHaveAttribute('data-fresh', 'true');
  });

  await test.step('E26: referral → the open page and the old link follow to the new visit', async () => {
    await apiPost(request, doctor, `/visits/${b.visit._id}/start`);
    await expect(page.getByTestId('called-alert')).toBeHidden();
    await expect(page.getByTestId('status-card')).toHaveAttribute('data-kind', 'IN_CONSULT');
    await apiPost(request, doctor, `/visits/${b.visit._id}/refer`, {
      targetDept: 'N',
      note: 'Numbness, needs neurology',
    });
    await expect(page).not.toHaveURL(new RegExp(`/p/${b.visit.publicId}$`));
    await expect(page.getByTestId('patient-token')).toHaveText(/^N-\d{3}$/);
    await expect(page.getByText('You were referred to Neurology')).toBeVisible();
    const newUrl = page.url();

    const old = await phone.newPage();
    await old.goto(`/p/${b.visit.publicId}`);
    await expect(old).toHaveURL(newUrl);
    await expect(old.getByTestId('patient-token')).toHaveText(/^N-\d{3}$/);
    await old.close();
  });

  await test.step('rules link opens the rules', async () => {
    await page.getByRole('link', { name: 'Rules of the queue' }).click();
    await expect(page).toHaveURL(/\/rules$/);
    await expect(page.getByTestId('rules-list').locator('li')).toHaveCount(10);
  });

  await phone.close();
  await tvCtx.close();
});

test('language toggle (EN/हिंदी) survives a reload', async ({ browser, request }) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const c = await register(request, staff, C);
  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  await page.goto(`/p/${c.visit.publicId}`);
  await expect(page.getByText('Your token')).toBeVisible();
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByText('आपका टोकन')).toBeVisible();
  await page.reload();
  await expect(page.getByText('आपका टोकन')).toBeVisible();
  await expect(page.getByRole('button', { name: 'हिन्दी' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main')).not.toContainText('Your token');
  await ctx.close();

  // Leave no one waiting in Orthopaedics: later specs expect their own patient on Call next.
  const doctor = await apiLogin(request, DOCTOR);
  await callSpecific(request, doctor, c.visit._id);
  await apiPost(request, doctor, `/visits/${c.visit._id}/not-here`);
});

/** Every patient name and phone the TV could possibly know about. */
async function knownPatients(request: APIRequestContext): Promise<string[]> {
  const seedDir = path.resolve(import.meta.dirname, '../../server/src/seed/data');
  const values = new Set<string>();
  for (const f of ['returningPatients.ts', 'storyPatients.ts']) {
    const src = readFileSync(path.join(seedDir, f), 'utf8');
    for (const m of src.matchAll(/\bname: '([^']+)'/g)) values.add(m[1]!);
    for (const m of src.matchAll(/\bphone: '(\d{10})'/g)) values.add(m[1]!);
  }
  for (const p of [A, B, C]) {
    values.add(p.name);
    values.add(p.phone);
  }
  // Plus whoever is in today's queues right now (registered by any spec).
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  for (const d of ['M', 'O', 'N']) {
    const q = await apiGet<Record<string, unknown>>(request, staff, `/queues/${d}`);
    for (const m of JSON.stringify(q).matchAll(/"name":"([^"]+)"/g)) values.add(m[1]!);
    for (const m of JSON.stringify(q).matchAll(/"phone":"(\d{10})"/g)) values.add(m[1]!);
  }
  return [...values].filter((v) => v.length >= 4);
}

test('TV shows no names, phones, bands, scores or symptoms (§11.6, F7)', async ({
  browser,
  request,
}) => {
  const secrets = await knownPatients(request);
  expect(secrets.length).toBeGreaterThan(20);

  const api = await request.get(`${API}/public/tv`);
  expect(api.ok()).toBe(true);
  const raw = await api.text();
  for (const s of secrets) expect(raw, s).not.toContain(s);
  for (const key of [
    '"band"',
    '"score"',
    '"triage"',
    '"chips"',
    '"symptoms"',
    '"patient"',
    '"phone"',
  ]) {
    expect(raw).not.toContain(key);
  }

  const ctx = await browser.newContext({ viewport: TV });
  const tv = await ctx.newPage();
  await tv.goto('/tv');
  await expect(tv.getByTestId('tv-board')).toBeVisible();
  for (const d of ['M', 'O', 'N']) await expect(tv.getByTestId(`tv-col-${d}`)).toBeVisible();
  const text = await tv.locator('body').innerText();
  for (const s of secrets) expect(text, s).not.toContain(s);
  for (const label of Object.values(en.chips)) expect(text).not.toContain(label);
  for (const band of ['URGENT', 'PRIORITY', 'ROUTINE', 'Priority', 'Routine']) {
    expect(text).not.toContain(band);
  }
  await ctx.close();
});

test('TV: Enable sound until clicked (E28), then a sound toggle', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: TV });
  const tv = await ctx.newPage();
  await tv.goto('/tv');
  const enable = tv.getByTestId('tv-enable-sound');
  await expect(enable).toBeVisible();
  await expect(enable).toContainText('Enable sound');
  await enable.click();
  await expect(enable).toHaveCount(0);
  const toggle = tv.getByTestId('tv-sound-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await ctx.close();
});

test('rules page loads in English and Hindi', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  await page.goto('/rules');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rules of the queue');
  const items = page.getByTestId('rules-list').locator('li');
  await expect(items).toHaveCount(10);
  await expect(items.nth(2)).toContainText('After 90 minutes');
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('कतार के नियम');
  await expect(items.nth(2)).toContainText('90 मिनट');
  await expect(page.getByTestId('rules-list')).not.toContainText('minutes');
  await ctx.close();
});

/** Proxies the page's Socket.IO websocket so a test can cut it (block) and allow it back. */
async function controllableSocket(page: Page, room: string) {
  let blocked = false;
  let joined = 0;
  const live: { close: () => Promise<void> }[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (blocked) {
      void ws.close();
      return;
    }
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      // The page has joined its rooms (§15) once it sends this.
      if (typeof m === 'string' && m.includes('"join"') && m.includes(room)) joined++;
      server.send(m);
    });
    server.onMessage((m) => ws.send(m));
    live.push(ws);
  });
  return {
    joined: () => joined,
    async block() {
      blocked = true;
      for (const ws of live.splice(0)) await ws.close();
    },
    unblock() {
      blocked = false;
    },
  };
}

test('E25: socket loss shows Reconnecting…, and the page catches up on reconnect', async ({
  browser,
  request,
}) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctor = await apiLogin(request, DOCTOR);
  const d = await register(request, staff, {
    name: 'Satnam Grewal',
    age: 33,
    gender: 'M',
    phone: '7033300004',
    chips: ['SWELLING'],
    deptCode: 'O',
  });

  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  const sock = await controllableSocket(page, 'dept:O');

  await page.goto(`/p/${d.visit.publicId}`);
  await expect(page.getByTestId('status-card')).toHaveAttribute('data-kind', 'WAITING');
  await expect.poll(sock.joined).toBeGreaterThan(0);
  await expect(page.getByTestId('reconnecting')).toHaveCount(0);

  await sock.block();
  await expect(page.getByTestId('reconnecting')).toBeVisible();
  await expect(page.getByTestId('reconnecting')).toContainText('Reconnecting…');

  // A change while the socket is down (the 60 s fallback refetch hasn't run yet).
  await apiPost(request, doctor, `/visits/${d.visit._id}/call`, { reason: 'e2e reconnect check' });
  await expect(page.getByTestId('called-alert')).toHaveCount(0);

  sock.unblock();
  await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId('called-alert')).toBeVisible();
  await expect(page.getByTestId('called-reconnecting')).toHaveCount(0);

  // The CALLED overlay covers the page, so it shows "Reconnecting…" itself.
  await sock.block();
  await expect(page.getByTestId('called-alert').getByTestId('called-reconnecting')).toBeVisible();
  await expect(page.getByTestId('called-reconnecting')).toContainText('Reconnecting…');
  sock.unblock();
  await expect(page.getByTestId('called-reconnecting')).toHaveCount(0, { timeout: 15_000 });

  // Leave Vikram free.
  await apiPost(request, doctor, `/visits/${d.visit._id}/start`);
  await apiPost(request, doctor, `/visits/${d.visit._id}/complete`, {});
  const visit = await request.get(`${API}/visits/${d.visit._id}`, { headers: bearer(doctor) });
  expect(visit.ok()).toBe(true);
  await ctx.close();
});

test('CALLED alert repeats for a second call missed offline (CALLED → MISSED → rejoin → CALLED)', async ({
  browser,
  request,
}) => {
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doctor = await apiLogin(request, DOCTOR);
  const d = await register(request, staff, {
    name: 'Harleen Bajwa',
    age: 29,
    gender: 'F',
    phone: '7033300005',
    chips: ['SWELLING'],
    deptCode: 'O',
  });

  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  // Count alerts through the vibration they make.
  await page.addInitScript(() => {
    const w = window as unknown as { __alerts: number };
    w.__alerts = 0;
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (p: number | number[]) => {
        if (Array.isArray(p)) w.__alerts++;
        return true;
      },
    });
  });
  const alerts = () => page.evaluate(() => (window as unknown as { __alerts: number }).__alerts);
  const sock = await controllableSocket(page, 'dept:O');

  await page.goto(`/p/${d.visit.publicId}`);
  await expect(page.getByTestId('status-card')).toHaveAttribute('data-kind', 'WAITING');
  await page.getByTestId('alerts-on').click(); // the tap that unlocks sound + vibration
  await expect.poll(sock.joined).toBeGreaterThan(0);

  await callSpecific(request, doctor, d.visit._id);
  await expect(page.getByTestId('called-alert')).toBeVisible();
  await expect.poll(alerts).toBe(1);

  // Offline through Not here → rejoin → called again: the page only ever sees CALLED.
  await sock.block();
  await expect(page.getByTestId('called-reconnecting')).toBeVisible();
  await apiPost(request, doctor, `/visits/${d.visit._id}/not-here`);
  await apiPost(request, staff, `/visits/${d.visit._id}/rejoin`);
  await callSpecific(request, doctor, d.visit._id);
  sock.unblock();
  await expect(page.getByTestId('called-reconnecting')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId('called-alert')).toBeVisible();
  await expect.poll(alerts).toBe(2);

  await apiPost(request, doctor, `/visits/${d.visit._id}/start`);
  await apiPost(request, doctor, `/visits/${d.visit._id}/complete`, {});
  await ctx.close();
});
