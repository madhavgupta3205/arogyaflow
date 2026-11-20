import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiGet, apiLogin, apiPost, bearer, register, signedIn } from './helpers';

// Prompt 10 review findings, end to end (average method):
//  - Stale fused image: the doctor reviews fusion run A, orders MRI + PET again (E18), the
//    new pair is fused (run B), and on the next review the Fused panel must never show
//    run A's image, not even for a moment while run B loads (the page stays open, so
//    run A's image is still in the client cache).
//  - Non-square images: run B uses a 256×128 crop of a real pair. The service pads it to a
//    centred square (not stretched), and the viewer shows MRI, PET, Fused and Blend in
//    identical square wells with the same fit, so the fused content sits exactly where
//    the originals are drawn.

const DATASET = path.resolve(import.meta.dirname, '../../datasets/fusion');
const DOCTOR = 'neha@arogya.demo';
const DOCTOR_NAME = 'Dr. Neha Mehta';

function datasetFile(kind: 'MRI' | 'PET'): Buffer {
  const f = path.join(DATASET, kind, '25015.png');
  if (!existsSync(f)) {
    throw new Error(`${f} missing: run fusion-service/scripts/download_dataset.sh`);
  }
  return readFileSync(f);
}

/** Rows 64..191 of a 256×256 slice → a 256×128 PNG (cuts through the brain). */
async function cropWide(page: Page, png: Buffer): Promise<Buffer> {
  const b64 = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      c.getContext('2d')!.drawImage(img, 0, 64, 256, 128, 0, 0, 256, 128);
      return c.toDataURL('image/png').split(',')[1]!;
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
  return Buffer.from(b64, 'base64');
}

interface Detail {
  visit: {
    _id: string;
    fusionStatus: string;
    fusion?: { runId?: string; sources?: { mri: { orderId: string }; pet: { orderId: string } } };
  };
  tests: { _id: string; testKey: string; status: string }[];
  fusionSources: { mri: { orderId: string }; pet: { orderId: string } } | null;
}

async function uploadOpenScans(
  request: APIRequestContext,
  staff: string,
  tech: string,
  visitId: string,
  files: Record<'MRI' | 'PET', Buffer>,
) {
  const d = await apiGet<Detail>(request, staff, `/visits/${visitId}`);
  const open = d.tests.filter((o) => o.status === 'ORDERED');
  expect(open.map((o) => o.testKey).sort()).toEqual(['MRI', 'PET']);
  for (const kind of ['MRI', 'PET'] as const) {
    const o = open.find((x) => x.testKey === kind)!;
    const r = await request.post(`${API}/tests/${o._id}/complete`, {
      headers: bearer(tech),
      multipart: {
        files: { name: `${kind.toLowerCase()}.png`, mimeType: 'image/png', buffer: files[kind] },
      },
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  return Object.fromEntries(open.map((o) => [o.testKey, o._id])) as Record<'MRI' | 'PET', string>;
}

async function readyRun(request: APIRequestContext, staff: string, visitId: string) {
  let d: Detail | null = null;
  await expect
    .poll(async () => {
      d = await apiGet<Detail>(request, staff, `/visits/${visitId}`);
      return d.visit.fusionStatus;
    })
    .toBe('READY');
  return d!;
}

test('Re-run never shows the old fused image; a non-square pair lines up', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const staff = await apiLogin(request, 'staff1@arogya.demo');
  const doc = await apiLogin(request, DOCTOR);
  const tech = await apiLogin(request, 'tech1@arogya.demo');
  const doctor = await (await signedIn(browser, doc)).newPage();
  const viewer = doctor.getByTestId('fusion-viewer');
  const fusedImg = viewer.getByTestId('fusion-panel-fused').locator('img');

  const v = (
    await register(request, staff, {
      name: 'Harpreet Kaur',
      age: 52,
      gender: 'F',
      phone: '7033300003',
      chips: ['HEADACHE'],
      deptCode: 'N',
    })
  ).visit;

  let runA = '';
  let srcA = '';
  await test.step('run A: square pair fused and reviewed', async () => {
    await apiPost(request, doc, `/visits/${v._id}/call`, { reason: 'Re-run e2e' });
    await apiPost(request, doc, `/visits/${v._id}/start`);
    await apiPost(request, doc, `/visits/${v._id}/order-tests`, {
      tests: [{ testKey: 'MRI' }, { testKey: 'PET' }],
    });
    await uploadOpenScans(request, staff, tech, v._id, {
      MRI: datasetFile('MRI'),
      PET: datasetFile('PET'),
    });
    runA = (await readyRun(request, staff, v._id)).visit.fusion!.runId!;
    expect(runA).toBeTruthy();

    await apiPost(request, staff, `/visits/${v._id}/check-in`);
    await doctor.goto('/doctor');
    await expect(doctor.getByTestId('doctor-name')).toHaveText(DOCTOR_NAME);
    await apiPost(request, doc, `/visits/${v._id}/call`, { reason: 'Re-run e2e review 1' });
    await doctor.getByRole('button', { name: 'Start consult' }).click();
    await expect(viewer.getByTestId('fusion-panel-fused')).toHaveAttribute('data-state', 'ready');
    srcA = (await fusedImg.getAttribute('src')) ?? '';
    expect(srcA).toMatch(/^data:image\/png;base64,/);
  });

  await test.step('E18: MRI + PET ordered again; a wide (256×128) pair is uploaded → run B', async () => {
    await apiPost(request, doc, `/visits/${v._id}/order-tests`, {
      tests: [{ testKey: 'MRI' }, { testKey: 'PET' }],
    });
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
    const scratch = await browser.newPage();
    const wide = {
      MRI: await cropWide(scratch, datasetFile('MRI')),
      PET: await cropWide(scratch, datasetFile('PET')),
    };
    await scratch.close();
    const orders = await uploadOpenScans(request, staff, tech, v._id, wide);
    // The fused pair is the newest MRI + newest PET (stored with the result).
    await expect
      .poll(async () => {
        const d = await apiGet<Detail>(request, staff, `/visits/${v._id}`);
        return d.visit.fusionStatus === 'READY' ? d.fusionSources : null;
      })
      .toMatchObject({ mri: { orderId: orders.MRI }, pet: { orderId: orders.PET } });
  });

  await test.step('review 2: the Fused panel only ever shows run B', async () => {
    // Record every image the Fused panel shows from now on.
    await doctor.evaluate(() => {
      const w = window as unknown as { __fused: string[] };
      w.__fused = [];
      const record = () => {
        const img = document.querySelector<HTMLImageElement>(
          '[data-testid="fusion-panel-fused"] img',
        );
        const src = img?.getAttribute('src');
        if (src && w.__fused.at(-1) !== src) w.__fused.push(src);
      };
      new MutationObserver(record).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['src'],
      });
    });
    await apiPost(request, staff, `/visits/${v._id}/check-in`);
    await apiPost(request, doc, `/visits/${v._id}/call`, { reason: 'Re-run e2e review 2' });
    await doctor.getByRole('button', { name: 'Start consult' }).click();
    await expect(viewer.getByTestId('fusion-panel-fused')).toHaveAttribute('data-state', 'ready');
    await expect(viewer.getByTestId('fusion-panel-mri')).toHaveAttribute('data-state', 'ready');
    const srcB = (await fusedImg.getAttribute('src')) ?? '';
    expect(srcB).not.toBe(srcA);
    const shown = await doctor.evaluate(() => (window as unknown as { __fused: string[] }).__fused);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.includes(srcA)).toBe(false);
    expect(new Set(shown)).toEqual(new Set([srcB]));
  });

  await test.step('non-square: identical square wells, same fit, fused content lines up', async () => {
    const imgs = viewer.locator('[data-testid^="fusion-panel-"] img');
    await expect(imgs).toHaveCount(5); // MRI, PET, Fused, Blend (MRI + PET layers)
    const geo = await imgs.evaluateAll((els) =>
      els.map((el) => {
        const i = el as HTMLImageElement;
        const r = i.getBoundingClientRect();
        const cs = getComputedStyle(i);
        return {
          w: r.width,
          h: r.height,
          nw: i.naturalWidth,
          nh: i.naturalHeight,
          fit: cs.objectFit,
          pos: cs.objectPosition,
        };
      }),
    );
    for (const g of geo) {
      expect(g.w).toBeGreaterThan(150);
      expect(Math.abs(g.w - g.h)).toBeLessThan(1); // square well
      expect(Math.abs(g.w - geo[0]!.w)).toBeLessThan(1); // all the same size
      expect(g.fit).toBe('contain');
      expect(g.pos).toBe('50% 50%');
    }
    const [mri, pet, fused] = geo;
    expect([mri!.nw, mri!.nh, pet!.nw, pet!.nh]).toEqual([256, 128, 256, 128]);
    expect([fused!.nw, fused!.nh]).toEqual([256, 256]); // padded, not stretched

    // Where the MRI is drawn in its well (contain, centred): rows 25%..75%.
    const drawnTop = (1 - mri!.nh / mri!.nw) / 2;
    // Where the fused image has content: its first and last non-black rows.
    const rows = await fusedImg.evaluate(async (el) => {
      const img = el as HTMLImageElement;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const lit: number[] = [];
      for (let y = 0; y < c.height; y++) {
        let max = 0;
        for (let x = 0; x < c.width; x++) {
          const k = (y * c.width + x) * 4;
          max = Math.max(max, data[k]!, data[k + 1]!, data[k + 2]!);
        }
        if (max > 8) lit.push(y);
      }
      return { first: lit[0]!, last: lit.at(-1)!, height: c.height };
    });
    // The fused content never reaches the padded bands, and fills the crop's rows.
    expect(rows.first / rows.height).toBeGreaterThanOrEqual(drawnTop - 1 / 256);
    expect((rows.last + 1) / rows.height).toBeLessThanOrEqual(1 - drawnTop + 1 / 256);
    expect(rows.first / rows.height).toBeLessThan(drawnTop + 8 / 256);
    expect((rows.last + 1) / rows.height).toBeGreaterThan(1 - drawnTop - 8 / 256);
  });

  await test.step('complete the review (frees Dr. Mehta)', async () => {
    await doctor.getByRole('button', { name: 'Complete', exact: true }).click();
    await expect(doctor.getByTestId('active-empty')).toBeVisible();
  });
});
