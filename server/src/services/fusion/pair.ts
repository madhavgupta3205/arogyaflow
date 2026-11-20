/**
 * PRD §9.5 fusion trigger, pure: a visit can be fused when it has a COMPLETED `MRI` order and
 * a COMPLETED `PET` order that each carry an image file. "The first image of each is used."
 * If a test was done more than once (E18, ordered again at a review), the most recently
 * completed order of each kind wins. Anything else → null (E22: no fusion).
 */

export const FUSION_TESTS = ['MRI', 'PET'] as const;
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg'] as const;

export interface PairOrder {
  _id: { toString(): string };
  testKey: string;
  status: string;
  completedAt?: Date | null;
  files: { path: string; mimeType: string }[];
}

export interface FusionSource {
  orderId: string;
  filename: string;
  mimeType: string;
}

export interface FusionPair {
  mri: FusionSource;
  pet: FusionSource;
}

function firstImage(o: PairOrder) {
  return o.files.find((f) => (IMAGE_MIME_TYPES as readonly string[]).includes(f.mimeType));
}

function pick(orders: readonly PairOrder[], testKey: string): FusionSource | null {
  const done = orders
    .filter((o) => o.testKey === testKey && o.status === 'COMPLETED' && firstImage(o))
    .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));
  const o = done[0];
  if (!o) return null;
  const f = firstImage(o)!;
  return { orderId: o._id.toString(), filename: f.path, mimeType: f.mimeType };
}

export function pickFusionPair(orders: readonly PairOrder[]): FusionPair | null {
  const mri = pick(orders, 'MRI');
  const pet = pick(orders, 'PET');
  return mri && pet ? { mri, pet } : null;
}

export function isFusionTest(testKey: string): boolean {
  return (FUSION_TESTS as readonly string[]).includes(testKey);
}
