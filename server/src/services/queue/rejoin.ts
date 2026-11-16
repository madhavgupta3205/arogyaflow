import { isRejoined, type QueueVisit } from './types.js';

/**
 * PRD §7.4 rejoin insertion, applied after the lane's own sort (§7.2 step 1).
 *
 * Approved rules (Prompt 2, Q1/Q13):
 *  - A rejoined visit is placed after k non-rejoined visits, where
 *    k = min(natural position, rejoinPosition, number of non-rejoined visits).
 *    So rejoining never puts a patient below where the lane's own order would.
 *  - `rejoinPosition` is decremented in the DB every time a visit of the same
 *    dept + lane is claimed, so the slot moves up as patients are called.
 *  - Rejoined visits landing on the same k go in rejoin-time order.
 *
 * `compare` is the lane's sort comparator (negative = a goes first);
 * `visitOf` gets the visit fields from an item.
 */
export function applyRejoinInsertion<T>(
  items: readonly T[],
  compare: (a: T, b: T) => number,
  visitOf: (t: T) => QueueVisit,
): T[] {
  const base = items.filter((t) => !isRejoined(visitOf(t))).sort(compare);
  const rejoined = items.filter((t) => isRejoined(visitOf(t)));
  if (rejoined.length === 0) return base;

  const placed = rejoined
    .map((v) => {
      const natural = base.filter((b) => compare(b, v) < 0).length;
      const slot = Math.max(0, visitOf(v).rejoinPosition ?? 0);
      return { v, k: Math.min(natural, slot, base.length) };
    })
    .sort(
      (a, b) =>
        a.k - b.k ||
        time(visitOf(a.v).rejoinedAt) - time(visitOf(b.v).rejoinedAt) ||
        compare(a.v, b.v),
    );

  const out: T[] = [];
  let p = 0;
  for (let i = 0; i <= base.length; i++) {
    while (p < placed.length && placed[p]!.k === i) out.push(placed[p++]!.v);
    if (i < base.length) out.push(base[i]!);
  }
  return out;
}

function time(d: Date | null | undefined): number {
  return d ? d.getTime() : Number.MAX_SAFE_INTEGER;
}
