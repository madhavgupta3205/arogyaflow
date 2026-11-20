// §17.8 Fusion routes (Prompt 10) + the §17 additions: GET /visits/:id `fusionSources`,
// GET /tests/completed-today `fusionStatus`.
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { Visit } from '../models/Visit.js';
import { settleFusion } from '../services/fusion/index.js';
import {
  PNG,
  app,
  auth,
  get,
  post,
  setupApiHospital,
  useApiClock,
  useTempUploads,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { FUSED_PNG, uploadResult, useFakeFusion, visitWithOrders } from '../test/fusionFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
useApiClock();
useTempUploads();
const fake = useFakeFusion();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

async function pair(behaviour: 'ok' | 'throw' = 'ok') {
  fake.set({ kind: behaviour });
  const v = await visitWithOrders(h, ['MRI', 'PET']);
  await uploadResult(h.tokens.tech, v.orders.MRI!, [[PNG, 'mri.png']]);
  await uploadResult(h.tokens.tech, v.orders.PET!, [[PNG, 'pet.png']]);
  await settleFusion();
  fake.set({ kind: 'ok' });
  return v;
}

const binary = (path: string, token?: string) => {
  const r = request(app)
    .get(`/api${path}`)
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  return token ? r.set(auth(token)) : r;
};

describe('POST /fusion/:visitId/run', () => {
  it('TECHNICIAN re-runs a FAILED fusion → 202 PENDING → READY', async () => {
    const v = await pair('throw');
    const res = await post(`/fusion/${v.visitId}/run`, h.tokens.tech);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ visitId: v.visitId, fusionStatus: 'PENDING' });
    await settleFusion();
    expect((await Visit.findById(v.visitId).lean())!.fusionStatus).toBe('READY');
  });

  it('DOCTOR may re-run too', async () => {
    const v = await pair('throw');
    expect((await post(`/fusion/${v.visitId}/run`, h.tokens.m2)).status).toBe(202);
    await settleFusion();
  });

  it('STAFF 403, no token 401; the status is untouched', async () => {
    const v = await pair('throw');
    expect((await post(`/fusion/${v.visitId}/run`, h.tokens.staff)).status).toBe(403);
    expect((await post(`/fusion/${v.visitId}/run`, undefined)).status).toBe(401);
    expect((await Visit.findById(v.visitId).lean())!.fusionStatus).toBe('FAILED');
  });

  it('409 FUSION_NOT_FAILED when READY', async () => {
    const v = await pair();
    const res = await post(`/fusion/${v.visitId}/run`, h.tokens.tech);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('FUSION_NOT_FAILED');
  });

  it('409 NO_FUSION_PAIR when only MRI exists (E22)', async () => {
    const v = await visitWithOrders(h, ['MRI']);
    await uploadResult(h.tokens.tech, v.orders.MRI!, [[PNG, 'mri.png']]);
    const res = await post(`/fusion/${v.visitId}/run`, h.tokens.tech);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_FUSION_PAIR');
  });

  it('404 for an unknown or malformed visit id', async () => {
    expect((await post(`/fusion/${new Types.ObjectId()}/run`, h.tokens.tech)).status).toBe(404);
    expect((await post('/fusion/not-an-id/run', h.tokens.tech)).status).toBe(404);
  });
});

describe('GET /fusion/:visitId/image', () => {
  it('DOCTOR gets the PNG, not cached', async () => {
    const v = await pair();
    const res = await binary(`/fusion/${v.visitId}/image`, h.tokens.n1);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect((res.body as Buffer).equals(FUSED_PNG)).toBe(true);
  });

  it('?run= serves only that run; a replaced run is 404 FUSION_RUN_REPLACED', async () => {
    const v = await pair();
    const run = (await Visit.findById(v.visitId).lean())!.fusion!.runId!;
    expect((await binary(`/fusion/${v.visitId}/image?run=${run}`, h.tokens.n1)).status).toBe(200);
    const old = await get(`/fusion/${v.visitId}/image?run=0123456789abcdef01234567`, h.tokens.n1);
    expect(old.status).toBe(404);
    expect(old.body.error.code).toBe('FUSION_RUN_REPLACED');
  });

  it('TECHNICIAN and STAFF 403; no token 401', async () => {
    const v = await pair();
    expect((await get(`/fusion/${v.visitId}/image`, h.tokens.tech)).status).toBe(403);
    expect((await get(`/fusion/${v.visitId}/image`, h.tokens.staff)).status).toBe(403);
    expect((await get(`/fusion/${v.visitId}/image`)).status).toBe(401);
  });

  it('404 FUSION_NOT_READY when FAILED or not applicable', async () => {
    const failed = await pair('throw');
    const r1 = await get(`/fusion/${failed.visitId}/image`, h.tokens.m1);
    expect(r1.status).toBe(404);
    expect(r1.body.error.code).toBe('FUSION_NOT_READY');
    const none = await visitWithOrders(h, ['CBC'], '9811100002');
    expect((await get(`/fusion/${none.visitId}/image`, h.tokens.m1)).status).toBe(404);
  });
});

describe('§17 additions (Prompt 10)', () => {
  it('GET /visits/:id has fusionSources (the pair that is fused), null without a pair', async () => {
    const v = await pair();
    const res = await get(`/visits/${v.visitId}`, h.tokens.m1);
    expect(res.body.fusionSources).toEqual({
      mri: {
        orderId: v.orders.MRI,
        filename: expect.stringMatching(/\.png$/),
        mimeType: 'image/png',
      },
      pet: {
        orderId: v.orders.PET,
        filename: expect.stringMatching(/\.png$/),
        mimeType: 'image/png',
      },
    });
    expect(res.body.visit.fusionStatus).toBe('READY');
    const only = await visitWithOrders(h, ['MRI'], '9811100002');
    expect((await get(`/visits/${only.visitId}`, h.tokens.m1)).body.fusionSources).toBeNull();
  });

  it('GET /tests/completed-today items carry the visit fusionStatus', async () => {
    const v = await pair('throw');
    const items = (await get('/tests/completed-today', h.tokens.tech)).body.items as {
      testKey: string;
      fusionStatus: string;
      visitId: string;
    }[];
    // Same pinned completedAt, so compare as a set.
    expect(items.map((i) => [i.testKey, i.fusionStatus]).sort()).toEqual([
      ['MRI', 'FAILED'],
      ['PET', 'FAILED'],
    ]);
    expect(items[0]!.visitId).toBe(v.visitId);
  });
});
