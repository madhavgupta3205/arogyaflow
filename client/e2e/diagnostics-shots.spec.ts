import { expect, test, type Page } from '@playwright/test';
import { apiLogin, signedIn, SHOTS } from './helpers';

// arogya-ui §6.4: the Diagnostics Desk worklist and the completed list, forced empty,
// failing and loading (1366×768). The busy worklist, drawer, upload errors and recently
// completed shots come from the real flow in diagnostics.spec.ts.

const WORKLIST = '**/api/tests/worklist';
const COMPLETED = '**/api/tests/completed-today**';

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}@1366x768.png`, animations: 'disabled' });
}

test('Diagnostics Desk: empty, error and loading states', async ({ browser, request }) => {
  const ctx = await signedIn(browser, await apiLogin(request, 'tech1@arogya.demo'));
  const page = await ctx.newPage();

  await test.step('empty', async () => {
    await page.route(WORKLIST, (r) => r.fulfill({ json: { items: [] } }));
    await page.route(COMPLETED, (r) => r.fulfill({ json: { items: [] } }));
    await page.goto('/diagnostics');
    await expect(page.getByText('No lab tests waiting')).toBeVisible();
    await expect(page.getByText('No lab tests completed today')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Lab/ })).toContainText('0');
    await shot(page, 'diagnostics-empty');
    await page.getByRole('tab', { name: /Radiology/ }).click();
    await expect(page.getByText('No radiology tests waiting')).toBeVisible();
    await expect(page.getByText('No radiology tests completed today')).toBeVisible();
  });

  await test.step('error (retries, then the error row with Retry now)', async () => {
    await page.unrouteAll();
    await page.route(WORKLIST, (r) =>
      r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'down' } } }),
    );
    await page.route(COMPLETED, (r) =>
      r.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'down' } } }),
    );
    await page.goto('/diagnostics');
    await expect(page.getByText("Couldn't load the worklist. Retrying…")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("Couldn't load today's completed tests. Retrying…")).toBeVisible({
      timeout: 20_000,
    });
    // Worklist, Recently completed and (Prompt 10) the Fusion today panel.
    await expect(page.getByText("Couldn't load the fusion status. Retrying…")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry now' })).toHaveCount(3);
    await shot(page, 'diagnostics-error');
  });

  await test.step('loading (skeleton rows)', async () => {
    await page.unrouteAll();
    await page.route(WORKLIST, () => new Promise(() => {}));
    await page.route(COMPLETED, () => new Promise(() => {}));
    await page.goto('/diagnostics');
    await expect(page.getByTestId('worklist').getByText('Loading')).toBeAttached();
    await shot(page, 'diagnostics-loading');
  });

  await test.step('keyboard: Tab to a token, Enter opens the drawer, Esc returns focus', async () => {
    await page.unrouteAll();
    const item = {
      orderId: '000000000000000000000001',
      visitId: '000000000000000000000002',
      token: 'O-014',
      band: 'URGENT',
      patient: { name: 'Venkatasubramanian Raghunathan', age: 58, gender: 'M' },
      testKey: 'XRAY',
      testName: 'X-ray',
      category: 'RADIOLOGY',
      locationCode: 'R-1',
      note: null,
      orderedBy: 'Dr. Simran Gill',
      orderedAt: new Date(Date.now() - 75 * 60_000).toISOString(),
      waitingMinutes: 75,
    };
    await page.route(WORKLIST, (r) => r.fulfill({ json: { items: [item] } }));
    await page.route(COMPLETED, (r) => r.fulfill({ json: { items: [] } }));
    await page.goto('/diagnostics');
    await page.getByRole('tab', { name: /Radiology/ }).click();
    const token = page.getByRole('button', { name: 'Open X-ray for O-014' });
    await expect(page.getByTestId('worklist-row')).toContainText('1 h 15 min');
    await token.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(token).toBeFocused();
    await shot(page, 'diagnostics-focus');
    await page.keyboard.press('Enter');
    const drawer = page.getByTestId('order-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('order-note')).toHaveText('No note');
    await expect(drawer).toContainText('JPG or PNG · up to 10 MB each · 1–5 files');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(token).toBeFocused();
  });

  await test.step('the drawer stays open while Mark completed runs; an error shows only inside it, success as a toast', async () => {
    let release: (ok: boolean) => void = () => {};
    await page.route('**/api/tests/*/complete', (r) => {
      release = (ok) =>
        void (ok
          ? r.fulfill({ json: { order: {} } })
          : r.fulfill({
              status: 409,
              json: { error: { code: 'ORDER_NOT_OPEN', message: 'Test is not open' } },
            }));
    });
    const token = page.getByRole('button', { name: 'Open X-ray for O-014' });
    const drawer = page.getByTestId('order-drawer');
    const complete = drawer.getByRole('button', { name: 'Mark completed' });
    const close = drawer.getByRole('button', { name: 'Close' });

    for (const ok of [false, true]) {
      if (!(await drawer.isVisible())) await token.click();
      await expect(drawer).toBeVisible();
      await page.getByTestId('file-input').setInputFiles({
        name: 'xray.png',
        mimeType: 'image/png',
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
      });
      await complete.click();
      await expect(drawer.getByRole('button', { name: 'Saving…' })).toBeDisabled();
      // Esc, a click on the overlay and the X are all ignored mid-request.
      await page.keyboard.press('Escape');
      await page.mouse.click(40, 400);
      await expect(close).toBeDisabled();
      await expect(drawer).toBeVisible();
      if (ok) await shot(page, 'diagnostics-drawer-busy');
      release(ok);
      if (ok) {
        await expect(drawer).toBeHidden();
        await expect(
          page.getByText('X-ray for O-014 marked completed', { exact: true }),
        ).toBeVisible();
      } else {
        await expect(drawer).toBeVisible();
        await expect(drawer.getByText(/This test is no longer open/)).toBeVisible();
        // The drawer is open, so the error shows only inside it: no toast as well.
        await page.waitForTimeout(300);
        await expect(
          page.getByText("Couldn't mark X-ray for O-014 completed", { exact: true }),
        ).toHaveCount(0);
        // Closable again once the request is done; Esc goes straight to the drawer.
        await expect(close).toBeEnabled();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
      }
    }
  });

  await ctx.close();
});
