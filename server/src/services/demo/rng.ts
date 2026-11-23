// Seeded randomness for the demo (§19): reproducible in tests with a fixed seed.
import { createHash } from 'node:crypto';

export type Rng = () => number;

/** mulberry32: small, fast, seeded; returns [0, 1). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A fixed [0, 1) number per key (e.g. visit id + what is being decided). The bots'
 * durations and choices come from this, so a decision doesn't change between ticks,
 * after a server restart or when a bot takes over from a human.
 */
export function hashUnit(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0) / 4294967296;
}

/** min + u × (max − min) */
export const between = (u: number, [min, max]: readonly [number, number]) => min + u * (max - min);

export function pick<T>(rng: Rng, list: readonly T[]): T {
  if (list.length === 0) throw new Error('pick from an empty list');
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;
}

/** Picks a key by weight (weights ≥ 0, not all zero). */
export function weighted<K extends string>(rng: Rng, weights: Readonly<Record<K, number>>): K {
  const entries = Object.entries(weights) as [K, number][];
  const total = entries.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) throw new Error('all weights are zero');
  let r = rng() * total;
  for (const [k, w] of entries) {
    if (w <= 0) continue;
    if (r < w) return k;
    r -= w;
  }
  return entries.filter(([, w]) => w > 0).at(-1)![0];
}
