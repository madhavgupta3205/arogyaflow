import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import { env } from '../../config/env.js';
import type { FusionStatus } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, fusionChanged } from '../../socket/events.js';
import type { LeanVisit } from '../queue/queries.js';
import { getUploadsDir } from '../tests/files.js';
import {
  FusionServiceError,
  httpFusionClient,
  type FusionClient,
  type FusionHealth,
  type FusionMethod,
} from './client.js';
import { FUSION_TESTS, isFusionTest, pickFusionPair, type FusionPair } from './pair.js';

/**
 * PRD §9.5 / §10.4 fusion run, owned by the server:
 *   NOT_APPLICABLE | READY | FAILED  --claim-->  PENDING  --/fuse-->  READY | FAILED
 * The claim is atomic (`findOneAndUpdate` on the allowed statuses), so one pair is fused
 * once even when two uploads finish together. Every change emits `fusion:changed` (§15).
 * A failure of any kind (service down, timeout, bad answer, missing file) is FAILED (E21);
 * uploads and the rest of the server never wait for fusion.
 * READY stores the fused pair (`fusion.sources`) and a `runId`; an upload that lands while
 * PENDING is picked up by a follow-up run, so the result always ends on the newest pair.
 */

export const FUSED_FILENAME = 'fusion.png';
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let client: FusionClient = httpFusionClient;
let method: FusionMethod = env.FUSION_METHOD;

/** Replace the fusion client; returns the previous one (tests). */
export function setFusionClient(next: FusionClient): FusionClient {
  const prev = client;
  client = next;
  return prev;
}

/** Replace the method sent to /fuse; returns the previous one (tests). */
export function setFusionMethod(next: FusionMethod): FusionMethod {
  const prev = method;
  method = next;
  return prev;
}

// Background runs are tracked so tests (and a graceful stop) can wait for them.
const inFlight = new Set<Promise<unknown>>();
function track<T>(p: Promise<T>): Promise<T> {
  inFlight.add(p);
  void p.finally(() => inFlight.delete(p)).catch(() => {});
  return p;
}
/** Resolves when every background fusion started so far has settled. */
export async function settleFusion(): Promise<void> {
  while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
}

export type FusionTrigger = 'auto' | 'manual';

/** Auto (a new MRI/PET upload, E18 included) from any status but PENDING; manual only after FAILED. */
const CLAIMABLE: Record<FusionTrigger, FusionStatus[]> = {
  auto: ['NOT_APPLICABLE', 'READY', 'FAILED'],
  manual: ['FAILED'],
};

function emitFusion(v: LeanVisit): void {
  emitEvent(fusionChanged(v));
}

export async function loadFusionPair(visitId: Types.ObjectId | string): Promise<FusionPair | null> {
  const orders = await TestOrder.find({ visitId, testKey: { $in: FUSION_TESTS } }).lean();
  return pickFusionPair(orders);
}

/** Atomically move the visit to PENDING; null if another run holds it or the status doesn't allow it. */
export async function claimFusion(
  visitId: Types.ObjectId | string,
  trigger: FusionTrigger,
): Promise<LeanVisit | null> {
  const claimed = await Visit.findOneAndUpdate(
    { _id: visitId, fusionStatus: { $in: CLAIMABLE[trigger] } },
    // The old image (if any) belongs to an older pair; it must not show next to the new one.
    { $set: { fusionStatus: 'PENDING' }, $unset: { fusion: 1 } },
    { returnDocument: 'after' },
  ).lean<LeanVisit>();
  if (claimed) emitFusion(claimed);
  return claimed;
}

class FusionTimeout extends Error {
  constructor(ms: number) {
    super(`fusion timed out after ${ms} ms`);
    this.name = 'FusionTimeout';
  }
}

/** Call /fuse for a claimed (PENDING) visit and store READY or FAILED. Never throws. */
export async function executeFusion(
  visit: LeanVisit,
  pair: FusionPair,
): Promise<'READY' | 'FAILED'> {
  const visitId = visit._id.toString();
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    const settings = await getSettings();
    const dir = path.join(getUploadsDir(), visitId);
    const read = async (s: FusionPair['mri']) => ({
      buffer: await readFile(path.join(dir, s.orderId, s.filename)),
      mimeType: s.mimeType,
      filename: s.filename,
    });
    const [mri, pet] = await Promise.all([read(pair.mri), read(pair.pet)]);
    // Our own timer (Settings fusionTimeoutMs, §18) aborts the request, and the race makes
    // sure a client that ignores the signal still ends as FAILED.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new FusionTimeout(settings.fusionTimeoutMs);
        controller.abort(err);
        reject(err);
      }, settings.fusionTimeoutMs);
    });
    const result = await Promise.race([
      client.fuse({
        baseUrl: settings.fusionServiceUrl,
        mri,
        pet,
        method,
        signal: controller.signal,
      }),
      timeout,
    ]);
    if (!result.png.subarray(0, 8).equals(PNG_MAGIC)) {
      throw new FusionServiceError('fused image is not a PNG');
    }
    // Next to the orders (§10.4): uploads/{visitId}/fusion.png, written atomically.
    const tmp = path.join(dir, `${FUSED_FILENAME}.${process.pid}.tmp`);
    await writeFile(tmp, result.png);
    await rename(tmp, path.join(dir, FUSED_FILENAME));
    const ready = await Visit.findOneAndUpdate(
      { _id: visit._id, fusionStatus: 'PENDING' },
      {
        $set: {
          fusionStatus: 'READY',
          fusion: {
            imagePath: path.posix.join(visitId, FUSED_FILENAME),
            metrics: result.metrics,
            model: result.model,
            ms: Math.round(result.ms),
            runId: new Types.ObjectId().toString(),
            // What was actually fused; GET /visits/:id shows these originals next to it.
            sources: { mri: pair.mri, pet: pair.pet },
          },
        },
      },
      { returnDocument: 'after' },
    ).lean<LeanVisit>();
    if (ready) emitFusion(ready);
    return 'READY';
  } catch (err) {
    console.warn(
      `Fusion failed for visit ${visitId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    const failed = await Visit.findOneAndUpdate(
      { _id: visit._id, fusionStatus: 'PENDING' },
      { $set: { fusionStatus: 'FAILED' } },
      { returnDocument: 'after' },
    )
      .lean<LeanVisit>()
      .catch(() => null);
    if (failed) emitFusion(failed);
    return 'FAILED';
  } finally {
    clearTimeout(timer);
  }
}

export function samePair(a: FusionPair, b: FusionPair): boolean {
  const same = (x: FusionPair['mri'], y: FusionPair['mri']) =>
    x.orderId === y.orderId && x.filename === y.filename;
  return same(a.mri, b.mri) && same(a.pet, b.pet);
}

/** Safety stop for the follow-up loop below (each round needs a newer upload). */
const MAX_FOLLOW_UPS = 5;

/**
 * Execute, then reload the pair: an MRI/PET upload that landed while the visit was
 * PENDING couldn't claim it, so if the current pair differs from the one just fused the
 * visit is claimed again (auto) and fused with the newest pair. Ends when the pair is
 * unchanged, or another run holds the claim (that run does the same check).
 */
async function executeUntilCurrent(
  visit: LeanVisit,
  pair: FusionPair,
): Promise<'READY' | 'FAILED'> {
  let result = await executeFusion(visit, pair);
  for (let i = 0; i < MAX_FOLLOW_UPS; i++) {
    const latest = await loadFusionPair(visit._id);
    if (!latest || samePair(latest, pair)) break;
    const claimed = await claimFusion(visit._id, 'auto');
    if (!claimed) break;
    [visit, pair] = [claimed, latest];
    result = await executeFusion(visit, pair);
  }
  return result;
}

/** Claim + execute. Returns the final status, or null when there's no pair or no claim. */
export async function runFusion(
  visitId: Types.ObjectId | string,
  trigger: FusionTrigger,
): Promise<'READY' | 'FAILED' | null> {
  const pair = await loadFusionPair(visitId);
  if (!pair) return null; // E22: only MRI or only PET → stays NOT_APPLICABLE
  const claimed = await claimFusion(visitId, trigger);
  if (!claimed) return null;
  return executeUntilCurrent(claimed, pair);
}

/**
 * §9.5 trigger, called after an order was COMPLETED. Fire-and-forget: the upload response
 * never waits for fusion, and a failure here can't fail the upload.
 */
export function maybeTriggerFusion(visitId: Types.ObjectId | string, testKey: string): void {
  if (!isFusionTest(testKey)) return;
  void track(
    runFusion(visitId, 'auto').catch((err: unknown) => {
      console.warn(`Fusion trigger failed for visit ${String(visitId)}:`, err);
      return null;
    }),
  );
}

/** Manual re-run (§17.8, E21): the claim is awaited so the caller can answer 409; the run isn't. */
export function startFusionRun(visit: LeanVisit, pair: FusionPair): void {
  void track(
    executeUntilCurrent(visit, pair).catch((err: unknown) => {
      console.warn(`Fusion run failed for visit ${visit._id.toString()}:`, err);
      return null;
    }),
  );
}

/**
 * Server start: a PENDING visit has lost its request (the process that made it is gone),
 * so it becomes FAILED and shows the "Try fusion again" button. Returns the count.
 */
export async function failStalePendingFusion(): Promise<number> {
  const stale = await Visit.find({ fusionStatus: 'PENDING' }).lean<LeanVisit[]>();
  let n = 0;
  for (const v of stale) {
    const failed = await Visit.findOneAndUpdate(
      { _id: v._id, fusionStatus: 'PENDING' },
      { $set: { fusionStatus: 'FAILED' } },
      { returnDocument: 'after' },
    ).lean<LeanVisit>();
    if (failed) {
      emitFusion(failed);
      n += 1;
    }
  }
  return n;
}

export async function checkFusionHealth(timeoutMs = 2000): Promise<FusionHealth> {
  const settings = await getSettings();
  return client.health(settings.fusionServiceUrl, AbortSignal.timeout(timeoutMs));
}

/**
 * Startup log line. `npm run dev` starts the service alongside the server and the model
 * takes a few seconds to load, so this polls quietly and reports once.
 */
export function logFusionHealthWhenKnown(opts = { tries: 30, everyMs: 2000 }): void {
  void (async () => {
    const url = (await getSettings()).fusionServiceUrl;
    for (let i = 0; i < opts.tries; i++) {
      try {
        const h = await checkFusionHealth();
        console.log(
          `Fusion service: up at ${url} (${h.model ?? 'no model loaded, average only'}, ${h.device}); server method=${method}`,
        );
        return;
      } catch {
        await new Promise((r) => setTimeout(r, opts.everyMs));
      }
    }
    console.warn(
      `Fusion service: down at ${url}. MRI+PET fusion will be marked FAILED; the originals are still shown (E21).`,
    );
  })();
}
