import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  PATIENT_FIXTURES,
  patientFixture,
  tvFixture,
  type TvFixture,
} from '../src/pages/dev/public-fixtures';
import { SHOTS } from './helpers';

// Prompt 7 screenshots for the arogya-ui §6 review (saved to .shots/, gitignored):
//  - the patient page at 390×844 in every status and outcome, English and Hindi, plus
//    loading / error / invalid link;
//  - the TV at 1920×1080: busy, break, empty;
//  - /rules on a phone (EN, HI) and the A4 print render (PNG + PDF, one page).
// The public API is served from fixtures (page.route) so every state is deterministic.
// Each shot also checks: no horizontal overflow, no console errors.

type Lang = 'en' | 'hi';
const PHONE = { width: 390, height: 844 };
const TV = { width: 1920, height: 1080 };

async function setLang(page: Page, lang: Lang) {
  await page.addInitScript((l) => window.localStorage.setItem('arogya.lang', l), lang);
}

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // The socket can't reach the server for fixture ids; that isn't a page error.
    // Forced 404/500 states log "Failed to load resource"; that is expected here.
    if (m.type() === 'error' && !/socket\.io|WebSocket|Failed to load resource/i.test(m.text())) {
      errors.push(m.text());
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  expect(o.sw, 'horizontal overflow').toBeLessThanOrEqual(o.cw);
}

/** Elements whose text is cut off or spills out of their box (Hindi overflow check). */
async function clippedText(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
        bad.push(`${el.dataset.testid ?? el.tagName}: ${el.innerText.slice(0, 40)}`);
      }
    }
    return bad;
  }, selector);
}

test.describe('patient page shots (390×844)', () => {
  for (const lang of ['en', 'hi'] as const) {
    test(`every status · ${lang}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: PHONE });
      const page = await ctx.newPage();
      await setLang(page, lang);
      const errors = watchConsole(page);
      const now = new Date();
      const byId = new Map(
        PATIENT_FIXTURES.map((n) => {
          const card = patientFixture(n, now);
          return [card.publicId, { name: n, card }];
        }),
      );
      await page.route('**/api/public/visit/*', (route) => {
        const id = route.request().url().split('/').pop()!;
        const hit = byId.get(id);
        return hit
          ? route.fulfill({ json: hit.card })
          : route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } });
      });

      for (const [id, { name }] of byId) {
        await page.goto(`/p/${id}`);
        await expect(page.getByTestId('status-card')).toBeVisible();
        if (name === 'called') await expect(page.getByTestId('called-alert')).toBeVisible();
        await noHorizontalOverflow(page);
        await page.screenshot({
          path: `${SHOTS}/patient-${name}-${lang}@390x844.png`,
          fullPage: name !== 'called',
          animations: 'disabled',
        });
      }

      // Invalid link (404), error and loading states.
      await page.goto('/p/NoSuchLink');
      await expect(page.getByRole('alert')).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/patient-notfound-${lang}@390x844.png` });

      await page.unroute('**/api/public/visit/*');
      await page.route('**/api/public/visit/*', (r) =>
        r.fulfill({ status: 500, json: { error: { code: 'X', message: 'x' } } }),
      );
      await page.goto('/p/AAAAAAAAAA');
      await expect(page.getByRole('alert')).toBeVisible({ timeout: 15_000 });
      await page.screenshot({ path: `${SHOTS}/patient-error-${lang}@390x844.png` });

      await page.unroute('**/api/public/visit/*');
      await page.route('**/api/public/visit/*', () => new Promise(() => {}));
      await page.goto('/p/BBBBBBBBBB');
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/patient-loading-${lang}@390x844.png` });

      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
});

test.describe('patient page edge shots (390×844)', () => {
  for (const lang of ['en', 'hi'] as const) {
    test(`CALLED while offline; timeline from an earlier day · ${lang}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: PHONE });
      const page = await ctx.newPage();
      await setLang(page, lang);
      const errors = watchConsole(page);
      const now = new Date();
      const called = patientFixture('called', now);
      const review = patientFixture('tests-pending', now);
      const dayMs = 24 * 60 * 60_000;
      // Tests ordered two days ago: those steps show their date before the time.
      review.timeline = review.timeline.map((e) => ({
        ...e,
        at: new Date(Date.parse(e.at) - 2 * dayMs).toISOString(),
      }));
      await page.route('**/api/public/visit/*', (route) => {
        const id = route.request().url().split('/').pop()!;
        return route.fulfill({ json: id === called.publicId ? called : review });
      });
      // The first socket connects and joins, then drops; retries are refused: offline.
      let joined = false;
      await page.routeWebSocket(/\/socket\.io\//, (ws) => {
        if (joined) return void ws.close();
        const server = ws.connectToServer();
        server.onMessage((m) => ws.send(m));
        ws.onMessage((m) => {
          server.send(m);
          if (typeof m === 'string' && m.includes('"join"') && m.includes('dept:')) {
            joined = true;
            setTimeout(() => void ws.close(), 100);
          }
        });
      });

      await page.goto(`/p/${called.publicId}`);
      const alert = page.getByTestId('called-alert');
      await expect(alert).toBeVisible();
      await expect(alert.getByTestId('called-reconnecting')).toBeVisible();
      await noHorizontalOverflow(page);
      await page.screenshot({
        path: `${SHOTS}/patient-called-offline-${lang}@390x844.png`,
        animations: 'disabled',
      });

      await page.goto(`/p/${review.publicId}`);
      const steps = page.getByTestId('patient-timeline');
      await expect(steps).toBeVisible();
      const dateRe =
        lang === 'en' ? /\d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}/ : /\d{1,2} \S+, \d{2}:\d{2}/;
      await expect(steps.locator('li').first()).toContainText(dateRe);
      expect(await clippedText(page, '[data-testid="patient-timeline"] li')).toEqual([]);
      await noHorizontalOverflow(page);
      await page.screenshot({
        path: `${SHOTS}/patient-timeline-earlier-day-${lang}@390x844.png`,
        fullPage: true,
      });
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
});

test.describe('TV shots (1920×1080)', () => {
  for (const name of ['busy', 'break', 'empty'] as TvFixture[]) {
    test(name, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: TV });
      const page = await ctx.newPage();
      const errors = watchConsole(page);
      await page.route('**/api/public/tv*', (r) =>
        r.fulfill({ json: tvFixture(name, new Date()) }),
      );
      await page.goto('/tv');
      await expect(page.getByTestId('tv-board')).toBeVisible();
      await expect(page.getByTestId('tv-ticker')).toBeVisible();
      if (name === 'busy')
        await expect(page.getByTestId('tv-now-M')).toHaveAttribute('data-fresh', 'true');
      if (name === 'break') {
        // §11.6: the break line sits on the dept's name row; Now calling keeps all 3 calls.
        await expect(page.getByTestId('tv-col-O').getByTestId('tv-break-O')).toBeVisible();
        await expect(page.getByTestId('tv-now-O').getByTestId('tv-break-O')).toHaveCount(0);
        await expect(page.getByTestId('tv-now-O').locator('li')).toHaveCount(2); // + newest
        expect(await clippedText(page, '[data-testid^="tv-col-"]')).toEqual([]);
      }
      await noHorizontalOverflow(page);
      // Every lane cell and Now calling cell fits (no scrolling on the TV).
      expect(
        await clippedText(page, '[data-testid^="tv-lane-"], [data-testid^="tv-now-"]'),
      ).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/tv-${name}@1920x1080.png`, animations: 'disabled' });
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
});

test.describe('rules shots', () => {
  for (const lang of ['en', 'hi'] as const) {
    test(`phone · ${lang}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: PHONE });
      const page = await ctx.newPage();
      await setLang(page, lang);
      const errors = watchConsole(page);
      await page.goto('/rules');
      await expect(page.getByTestId('rules-list').locator('li')).toHaveCount(10);
      await noHorizontalOverflow(page);
      await page.screenshot({ path: `${SHOTS}/rules-${lang}@390x844.png`, fullPage: true });
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('A4 poster (print, bilingual, one page)', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 794, height: 1123 } });
    const page = await ctx.newPage();
    await page.goto('/rules');
    await expect(page.getByTestId('rules-list').locator('li')).toHaveCount(10);
    await page.emulateMedia({ media: 'print' });
    const poster = page.getByTestId('rules-poster');
    await expect(poster).toBeVisible();
    await expect(poster).toContainText('Rules of the queue');
    await expect(poster).toContainText('कतार के नियम');
    await page.screenshot({ path: `${SHOTS}/rules-print-a4@794x1123.png`, fullPage: true });
    const pdfPath = `${SHOTS}/rules-poster-a4.pdf`;
    await page.pdf({ path: pdfPath, format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pdf = readFileSync(pdfPath, 'latin1');
    const pages = pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
    expect(pages, 'poster prints on exactly one A4 page').toBe(1);
    await ctx.close();
  });
});
