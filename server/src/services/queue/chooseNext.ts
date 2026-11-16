import type { Lane } from '../../models/enums.js';

export interface NextChoice<V> {
  pick: V;
  lane: Lane;
  /** The doctor's new `newSinceReview` value to store on the Roster. */
  newSinceReview: number;
}

/**
 * PRD §7.5 interleave: one review after every `reviewInterleave` new patients,
 * or a review straight away when the New lane is empty (E5). Null = nobody waiting (E6).
 * `reviews` and `news` must already be in call order.
 */
export function chooseNext<V>(input: {
  reviews: readonly V[];
  news: readonly V[];
  newSinceReview: number;
  reviewInterleave: number;
}): NextChoice<V> | null {
  const { reviews, news, newSinceReview, reviewInterleave } = input;
  const review = reviews[0];
  const next = news[0];
  if (review !== undefined && (newSinceReview >= reviewInterleave || next === undefined)) {
    return { pick: review, lane: 'REVIEW', newSinceReview: 0 };
  }
  if (next !== undefined) {
    return { pick: next, lane: 'NEW', newSinceReview: newSinceReview + 1 };
  }
  return null;
}
