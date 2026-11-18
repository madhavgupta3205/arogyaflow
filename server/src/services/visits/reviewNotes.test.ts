import { describe, expect, it } from 'vitest';
import { appendReviewEntry, reviewHeading } from './reviewNotes.js';

const AT = new Date('2026-11-19T05:12:00Z'); // 10:42 IST

describe('review notes (§11.3, second review appends)', () => {
  it('heading is the IST date and time', () => {
    expect(reviewHeading(AT)).toBe('Review — 19 Nov, 10:42');
  });

  it('first review gets a heading; a second one is appended, never overwriting', () => {
    const first = appendReviewEntry(undefined, ' CBC normal ', AT);
    expect(first).toBe('Review — 19 Nov, 10:42\nCBC normal');
    const second = appendReviewEntry(first, 'MRI clear', new Date('2026-11-21T09:00:00Z'));
    expect(second).toBe('Review — 19 Nov, 10:42\nCBC normal\n\nReview — 21 Nov, 14:30\nMRI clear');
  });
});
