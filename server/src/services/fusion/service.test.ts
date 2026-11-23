import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings, SETTINGS_ID } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import type { OutboundEvent } from '../../socket/events.js';
import {
  JPG,
  PNG,
  get,
  post,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  useTempUploads,
  type ApiHospital,
} from '../../test/apiFixtures.js';
import {
  FUSED_PNG,
  METRICS,
  uploadResult,
  useFakeFusion,
  visitWithOrders,
} from '../../test/fusionFixtures.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import { httpFusionClient } from './client.js';
import {
  claimFusion,
  failStalePendingFusion,
  maybeTriggerFusion,
  runFusion,
  setFusionClient,
  settleFusion,
} from './service.js';

useMemoryMongo();
const clock = useApiClock();
const uploadsDir = useTempUploads();
const events = useRecordedEvents();
const fake = useFakeFusion();

/** Waits until the fake has been called `n` times (a held run has reached its gate). */
const callsReach = (n: number) =>
  vi.waitFor(() => expect(fake.calls.length).toBeGreaterThanOrEqual(n), { timeout: 5000 });

const MRI_PNG = Buffer.concat([PNG, Buffer.from(' mri')]);
const PET_PNG = Buffer.concat([PNG, Buffer.from(' pet')]);

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const fusionEvents = () =>
  events.filter(
    (e): e is Extract<OutboundEvent, { event: 'fusion:changed' }> => e.event === 'fusion:changed',
  );
const status = async (visitId: string) => (await Visit.findById(visitId).lean())!.fusionStatus;

async function completePair(tests = ['MRI', 'PET']) {
  const v = await visitWithOrders(h, tests);
  expect((await uploadResult(h.tokens.tech, v.orders.MRI!, [[MRI_PNG, 'mri.png']])).status).toBe(
    200,
  );
  expect((await uploadResult(h.tokens.tech, v.orders.PET!, [[PET_PNG, 'pet.png']])).status).toBe(
    200,
  );
  await settleFusion();
  return v;
}

describe('§9.5 trigger', () => {
  it('fuses once both MRI and PET are completed: NOT_APPLICABLE → PENDING → READY', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET', 'CBC']);
    expect(await status(v.visitId)).toBe('NOT_APPLICABLE');

    await uploadResult(h.tokens.tech, v.orders.MRI!, [[MRI_PNG, 'mri.png']]);
    await settleFusion();
    expect(fake.calls).toHaveLength(0);
    expect(await status(v.visitId)).toBe('NOT_APPLICABLE');

    await uploadResult(h.tokens.tech, v.orders.PET!, [[PET_PNG, 'pet.png']]);
    await settleFusion();
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.method).toBe('average');
    expect(call.mri.buffer.equals(MRI_PNG)).toBe(true);
    expect(call.pet.buffer.equals(PET_PNG)).toBe(true);
    expect(call.mri.mimeType).toBe('image/png');
    expect(call.baseUrl).toBe('http://localhost:8001'); // Settings fusionServiceUrl

    const visit = (await Visit.findById(v.visitId).lean())!;
    expect(visit.fusionStatus).toBe('READY');
    expect(visit.fusion).toMatchObject({
      imagePath: `${v.visitId}/fusion.png`,
      metrics: METRICS,
      model: 'average',
      ms: 42,
    });
    // Saved next to the orders.
    const saved = await readFile(path.join(uploadsDir(), v.visitId, 'fusion.png'));
    expect(saved.equals(FUSED_PNG)).toBe(true);

    // §15: PENDING then READY, to the ordering doctor and diagnostics.
    expect(fusionEvents().map((e) => e.payload)).toEqual([
      { visitId: v.visitId, fusionStatus: 'PENDING' },
      { visitId: v.visitId, fusionStatus: 'READY' },
    ]);
    expect(fusionEvents()[1]!.rooms).toEqual([`doctor:${h.m1.doctorId}`, 'diagnostics']);
  });

  it('a lab test completing does not trigger fusion', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET', 'CBC']);
    await uploadResult(h.tokens.tech, v.orders.CBC!, [[Buffer.from('%PDF-1.4\n'), 'cbc.pdf']]);
    await settleFusion();
    expect(fake.calls).toHaveLength(0);
  });

  it('uses the first image of each order', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET']);
    const second = Buffer.concat([JPG, Buffer.from(' second')]);
    await uploadResult(h.tokens.tech, v.orders.MRI!, [
      [MRI_PNG, 'a.png'],
      [second, 'b.jpg'],
    ]);
    await uploadResult(h.tokens.tech, v.orders.PET!, [
      [PET_PNG, 'c.png'],
      [second, 'd.jpg'],
    ]);
    await settleFusion();
    expect(fake.calls[0]!.mri.buffer.equals(MRI_PNG)).toBe(true);
    expect(fake.calls[0]!.pet.buffer.equals(PET_PNG)).toBe(true);
  });
});

describe('E22: only MRI or only PET', () => {
  it('only MRI ordered → NOT_APPLICABLE, no call, no event', async () => {
    const v = await visitWithOrders(h, ['MRI']);
    await uploadResult(h.tokens.tech, v.orders.MRI!, [[MRI_PNG, 'mri.png']]);
    await settleFusion();
    expect(fake.calls).toHaveLength(0);
    expect(await status(v.visitId)).toBe('NOT_APPLICABLE');
    expect(fusionEvents()).toHaveLength(0);
  });

  it('only PET ordered → NOT_APPLICABLE', async () => {
    const v = await visitWithOrders(h, ['PET']);
    await uploadResult(h.tokens.tech, v.orders.PET!, [[PET_PNG, 'pet.png']]);
    await settleFusion();
    expect(await status(v.visitId)).toBe('NOT_APPLICABLE');
  });

  it('MRI completed + PET cancelled → NOT_APPLICABLE', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET']);
    await post(`/tests/${v.orders.PET}/cancel`, h.tokens.tech, { reason: 'Patient did not come' });
    await uploadResult(h.tokens.tech, v.orders.MRI!, [[MRI_PNG, 'mri.png']]);
    await settleFusion();
    expect(fake.calls).toHaveLength(0);
    expect(await status(v.visitId)).toBe('NOT_APPLICABLE');
  });
});

describe('failures → FAILED (E21)', () => {
  it('the client throws', async () => {
    fake.set({ kind: 'throw' });
    const v = await completePair();
    expect(await status(v.visitId)).toBe('FAILED');
    expect((await Visit.findById(v.visitId).lean())!.fusion).toBeUndefined();
    expect(fusionEvents().map((e) => e.payload.fusionStatus)).toEqual(['PENDING', 'FAILED']);
  });

  it('timeout from Settings fusionTimeoutMs (the request is aborted)', async () => {
    await Settings.updateOne(
      { _id: SETTINGS_ID },
      { $set: { fusionTimeoutMs: 50 } },
      { upsert: true },
    );
    fake.set({ kind: 'hang' });
    const t0 = Date.now();
    const v = await completePair();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(await status(v.visitId)).toBe('FAILED');
    expect(fake.calls[0]!.signal.aborted).toBe(true);
  });

  it('an answer that is not a PNG', async () => {
    fake.set({ kind: 'notPng' });
    const v = await completePair();
    expect(await status(v.visitId)).toBe('FAILED');
  });

  it('E21: the real HTTP client with the service down (connection refused)', async () => {
    const port = await new Promise<number>((resolve) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    await Settings.updateOne(
      { _id: SETTINGS_ID },
      { $set: { fusionServiceUrl: `http://127.0.0.1:${port}` } },
      { upsert: true },
    );
    const prev = setFusionClient(httpFusionClient);
    try {
      const v = await completePair();
      expect(await status(v.visitId)).toBe('FAILED');
      // The upload itself succeeded and the visit moved on (T11).
      expect((await TestOrder.findById(v.orders.PET).lean())!.status).toBe('COMPLETED');
      expect((await Visit.findById(v.visitId).lean())!.status).toBe('REPORTS_READY');
    } finally {
      setFusionClient(prev);
    }
  });
});

describe('re-runs and claims', () => {
  it('manual re-run only from FAILED; then READY', async () => {
    fake.set({ kind: 'throw' });
    const v = await completePair();
    fake.set({ kind: 'ok' });
    expect(await runFusion(v.visitId, 'manual')).toBe('READY');
    expect(await status(v.visitId)).toBe('READY');
    // READY: no manual run.
    expect(await claimFusion(v.visitId, 'manual')).toBeNull();
    expect(await runFusion(v.visitId, 'manual')).toBeNull();
  });

  it('manual run from NOT_APPLICABLE / PENDING is refused', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET']);
    expect(await claimFusion(v.visitId, 'manual')).toBeNull();
    await Visit.updateOne({ _id: v.visitId }, { $set: { fusionStatus: 'PENDING' } });
    expect(await claimFusion(v.visitId, 'manual')).toBeNull();
    expect(await claimFusion(v.visitId, 'auto')).toBeNull();
  });

  it('two triggers at once claim once', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET']);
    fake.set({ kind: 'gate' });
    await uploadResult(h.tokens.tech, v.orders.MRI!, [[MRI_PNG, 'mri.png']]);
    await uploadResult(h.tokens.tech, v.orders.PET!, [[PET_PNG, 'pet.png']]);
    // The upload's run is waiting inside the fake; a second auto run finds PENDING.
    await callsReach(1);
    expect(await runFusion(v.visitId, 'auto')).toBeNull();
    fake.release();
    await settleFusion();
    expect(fake.calls).toHaveLength(1);
    expect(await status(v.visitId)).toBe('READY');
  });

  it('E18: a newer MRI fuses again from READY, and the old result is cleared meanwhile', async () => {
    const v = await completePair();
    expect(await status(v.visitId)).toBe('READY');
    const newer = Buffer.concat([PNG, Buffer.from(' mri v2')]);
    const { mkdir, writeFile } = await import('node:fs/promises');
    const order = await TestOrder.create({
      visitId: v.visitId,
      testKey: 'MRI',
      category: 'RADIOLOGY',
      locationCode: 'R-2',
      status: 'COMPLETED',
      orderedBy: h.m1.userId,
      orderedAt: new Date(),
      completedAt: new Date(Date.now() + 60_000),
      token: 'M-001',
      files: [
        { path: 'v2.png', mimeType: 'image/png', originalName: 'v2.png', size: newer.length },
      ],
    });
    const dir = path.join(uploadsDir(), v.visitId, order._id.toString());
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'v2.png'), newer);

    fake.set({ kind: 'gate' });
    const before = fake.calls.length;
    const run = runFusion(v.visitId, 'auto');
    await callsReach(before + 1);
    const mid = (await Visit.findById(v.visitId).lean())!;
    expect(mid.fusionStatus).toBe('PENDING');
    expect(mid.fusion).toBeUndefined();
    fake.release();
    expect(await run).toBe('READY');
    expect(fake.calls.at(-1)!.mri.buffer.equals(newer)).toBe(true);
  });

  it('server start: stale PENDING → FAILED with an event', async () => {
    const v = await visitWithOrders(h, ['MRI', 'PET']);
    await Visit.updateOne({ _id: v.visitId }, { $set: { fusionStatus: 'PENDING' } });
    expect(await failStalePendingFusion()).toBe(1);
    expect(await status(v.visitId)).toBe('FAILED');
    expect(fusionEvents().at(-1)!.payload).toEqual({ visitId: v.visitId, fusionStatus: 'FAILED' });
    expect(await failStalePendingFusion()).toBe(0);
  });
});

describe('the fused pair is the newest pair (review finding)', () => {
  /** A further ORDERED MRI/PET order on the visit, as when tests are ordered again (E18). */
  async function reorder(visitId: string, testKey: 'MRI' | 'PET') {
    await Visit.updateOne({ _id: visitId }, { $set: { status: 'TESTS_PENDING' } });
    const o = await TestOrder.create({
      visitId,
      testKey,
      category: 'RADIOLOGY',
      locationCode: testKey === 'MRI' ? 'R-2' : 'R-3',
      status: 'ORDERED',
      orderedBy: h.m1.userId,
      orderedAt: clock.get(),
      token: 'M-001',
    });
    return o._id.toString();
  }
  const minutes = (n: number) => new Date(clock.get().getTime() + n * 60_000);

  it('READY stores the fused orders and GET /visits/:id returns them as fusionSources', async () => {
    const v = await completePair();
    const visit = (await Visit.findById(v.visitId).lean())!;
    expect(visit.fusion!.sources).toMatchObject({
      mri: { orderId: v.orders.MRI, mimeType: 'image/png' },
      pet: { orderId: v.orders.PET, mimeType: 'image/png' },
    });
    expect(visit.fusion!.runId).toMatch(/^[0-9a-f]{24}$/);
    const detail = (await get(`/visits/${v.visitId}`, h.tokens.m1)).body;
    expect(detail.fusionSources).toEqual(visit.fusion!.sources);
  });

  it('a PET upload that lands while PENDING is fused next: READY ends on newest MRI + newest PET', async () => {
    const v = await completePair(); // MRI1 + PET1 → READY
    const firstRun = (await Visit.findById(v.visitId).lean())!.fusion!.runId;
    const mri2 = await reorder(v.visitId, 'MRI');
    const pet2 = await reorder(v.visitId, 'PET');
    const MRI2 = Buffer.concat([PNG, Buffer.from(' mri v2')]);
    const PET2 = Buffer.concat([PNG, Buffer.from(' pet v2')]);

    // MRI2 lands → fusion of MRI2 + PET1 starts and is held inside the fake.
    fake.set({ kind: 'gate' });
    clock.set(minutes(10));
    const before = fake.calls.length;
    expect((await uploadResult(h.tokens.tech, mri2, [[MRI2, 'mri2.png']])).status).toBe(200);
    await callsReach(before + 1);
    expect(await status(v.visitId)).toBe('PENDING');

    // PET2 lands while PENDING: its own trigger can't claim.
    clock.set(minutes(10));
    expect((await uploadResult(h.tokens.tech, pet2, [[PET2, 'pet2.png']])).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    expect(fake.calls).toHaveLength(2); // the first pair + the held MRI2 + PET1 run

    fake.set({ kind: 'ok' });
    fake.release();
    await settleFusion();

    // The held run finished with an old PET, so the visit was fused again.
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[1]!.pet.buffer.equals(PET_PNG)).toBe(true);
    expect(fake.calls[2]!.mri.buffer.equals(MRI2)).toBe(true);
    expect(fake.calls[2]!.pet.buffer.equals(PET2)).toBe(true);

    const visit = (await Visit.findById(v.visitId).lean())!;
    expect(visit.fusionStatus).toBe('READY');
    expect(visit.fusion!.sources!.mri.orderId).toBe(mri2);
    expect(visit.fusion!.sources!.pet.orderId).toBe(pet2);
    expect(visit.fusion!.runId).not.toBe(firstRun);
    const detail = (await get(`/visits/${v.visitId}`, h.tokens.m1)).body;
    expect(detail.fusionSources.mri.orderId).toBe(mri2);
    expect(detail.fusionSources.pet.orderId).toBe(pet2);
    expect(fusionEvents().map((e) => e.payload.fusionStatus)).toEqual([
      'PENDING',
      'READY',
      'PENDING',
      'READY',
      'PENDING',
      'READY',
    ]);
  });

  it('READY keeps showing the fused files even after a newer upload, until it is re-fused', async () => {
    const v = await completePair();
    // A newer PET exists but (e.g. the trigger was lost) the stored result is still the old pair.
    const pet2 = await reorder(v.visitId, 'PET');
    await TestOrder.updateOne(
      { _id: pet2 },
      {
        $set: {
          status: 'COMPLETED',
          completedAt: minutes(5),
          files: [{ path: 'p2.png', mimeType: 'image/png', originalName: 'p2.png', size: 9 }],
        },
      },
    );
    const detail = (await get(`/visits/${v.visitId}`, h.tokens.m1)).body;
    expect(detail.fusionSources.pet.orderId).toBe(v.orders.PET); // what the image shows
  });

  it('the follow-up stops when the pair is unchanged (one call per upload)', async () => {
    await completePair();
    expect(fake.calls).toHaveLength(1);
  });

  it('the follow-up runs whatever the outcome; its failure is FAILED as usual', async () => {
    const v = await completePair();
    const pet2 = await reorder(v.visitId, 'PET');
    fake.set({ kind: 'gate' });
    const before = fake.calls.length;
    const held = runFusion(v.visitId, 'auto'); // re-fuse the same pair, held in the fake
    await callsReach(before + 1);
    clock.set(minutes(10));
    expect(
      (
        await uploadResult(h.tokens.tech, pet2, [
          [Buffer.concat([PNG, Buffer.from(' p2')]), 'p2.png'],
        ])
      ).status,
    ).toBe(200);
    maybeTriggerFusion(v.visitId, 'PET'); // also refused: PENDING
    fake.set({ kind: 'throw' });
    fake.release();
    // The held run ends READY on the old pair, then the new pair is fused and fails.
    // Which run fuses it depends on timing: usually the held run's follow-up, but under
    // load the upload's own trigger can claim first once the held run is READY (both are
    // correct). The visit always ends FAILED after fusing the newest pair.
    await held;
    await settleFusion();
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls.at(-1)!.pet.buffer.toString()).toContain(' p2');
    expect(await status(v.visitId)).toBe('FAILED');
  });
});
