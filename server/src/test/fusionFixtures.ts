import request from 'supertest';
import { afterEach, beforeEach, expect } from 'vitest';
import { TestOrder } from '../models/TestOrder.js';
import {
  setFusionClient,
  setFusionMethod,
  type FuseRequest,
  type FuseResult,
  type FusionClient,
} from '../services/fusion/index.js';
import { PNG, app, auth, post, registerViaApi, type ApiHospital } from './apiFixtures.js';

/** A fused "image" that passes the PNG check. */
export const FUSED_PNG = Buffer.concat([PNG, Buffer.from(' fused')]);
export const METRICS = { entropy: 6.5, ssim: 0.71, mutualInformation: 3.4, qabf: 0.62 };

export type FakeBehaviour =
  | { kind: 'ok' }
  | { kind: 'throw'; message?: string }
  | { kind: 'hang' }
  | { kind: 'notPng' }
  | { kind: 'gate' }; // waits until release()

/** Fake fusion client: records calls; behaviour is set per test. */
export function useFakeFusion() {
  const calls: FuseRequest[] = [];
  const state: { behaviour: FakeBehaviour; release: () => void } = {
    behaviour: { kind: 'ok' },
    release: () => {},
  };
  const fake: FusionClient = {
    async fuse(req): Promise<FuseResult> {
      calls.push(req);
      const b = state.behaviour;
      if (b.kind === 'throw') throw new Error(b.message ?? 'fusion exploded');
      if (b.kind === 'hang') return new Promise<never>(() => {});
      if (b.kind === 'gate') await new Promise<void>((r) => (state.release = r));
      return {
        png: b.kind === 'notPng' ? Buffer.from('not a png') : FUSED_PNG,
        metrics: METRICS,
        method: req.method,
        model: req.method === 'model' ? 'swinfusion' : 'average',
        ms: 42,
      };
    },
    async health() {
      return { ok: true, model: 'fake', device: 'cpu' };
    },
  };
  let prevClient: FusionClient;
  let prevMethod: ReturnType<typeof setFusionMethod>;
  beforeEach(() => {
    calls.length = 0;
    state.behaviour = { kind: 'ok' };
    prevClient = setFusionClient(fake);
    prevMethod = setFusionMethod('average');
  });
  afterEach(() => {
    setFusionClient(prevClient);
    setFusionMethod(prevMethod);
  });
  return {
    calls,
    set: (b: FakeBehaviour) => {
      state.behaviour = b;
    },
    release: () => state.release(),
  };
}

/** Register in M, m1 calls + starts, orders `tests`. Returns the visit id and order ids by key. */
export async function visitWithOrders(h: ApiHospital, tests: string[], phone = '9811100001') {
  const visitId = (await registerViaApi(h.tokens.staff, { phone, name: 'Gurpreet Singh' })).body
    .visit._id as string;
  expect(
    (await post(`/visits/${visitId}/call`, h.tokens.m1, { reason: 'fusion test' })).status,
  ).toBe(200);
  expect((await post(`/visits/${visitId}/start`, h.tokens.m1)).status).toBe(200);
  const res = await post(`/visits/${visitId}/order-tests`, h.tokens.m1, {
    tests: tests.map((testKey) => ({ testKey })),
  });
  expect(res.status).toBe(200);
  const orders = await TestOrder.find({ visitId }).lean();
  return {
    visitId,
    orders: Object.fromEntries(orders.map((o) => [o.testKey, o._id.toString()])) as Record<
      string,
      string
    >,
  };
}

/** Technician completes an order with the given files. */
export function uploadResult(techToken: string, orderId: string, files: [Buffer, string][]) {
  let r = request(app).post(`/api/tests/${orderId}/complete`).set(auth(techToken));
  for (const [buf, name] of files) r = r.attach('files', buf, name);
  return r;
}
