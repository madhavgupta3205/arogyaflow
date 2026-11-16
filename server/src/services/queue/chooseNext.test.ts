import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../config/settingsDefaults.js';
import { chooseNext } from './chooseNext.js';

const I = SETTINGS_DEFAULTS.reviewInterleave;

describe('chooseNext — §7.5', () => {
  it('3:1 interleave: N N N R N N N R', () => {
    const news = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];
    const reviews = ['r1', 'r2', 'r3'];
    let nsr = 0;
    const picks: string[] = [];
    for (let i = 0; i < 8; i++) {
      const c = chooseNext({ reviews, news, newSinceReview: nsr, reviewInterleave: I })!;
      picks.push(c.pick);
      nsr = c.newSinceReview;
      (c.lane === 'NEW' ? news : reviews).splice(0, 1);
    }
    expect(picks).toEqual(['n1', 'n2', 'n3', 'r1', 'n4', 'n5', 'n6', 'r2']);
  });

  it('empty New lane takes a review regardless of the count (E5)', () => {
    expect(
      chooseNext({ reviews: ['r1'], news: [], newSinceReview: 0, reviewInterleave: I }),
    ).toEqual({
      pick: 'r1',
      lane: 'REVIEW',
      newSinceReview: 0,
    });
  });

  it('no reviews → keeps calling new patients and counting', () => {
    expect(
      chooseNext({ reviews: [], news: ['n1'], newSinceReview: 7, reviewInterleave: I }),
    ).toEqual({
      pick: 'n1',
      lane: 'NEW',
      newSinceReview: 8,
    });
  });

  it('both lanes empty → null (E6)', () => {
    expect(
      chooseNext({ reviews: [], news: [], newSinceReview: 3, reviewInterleave: I }),
    ).toBeNull();
  });

  it('uses the interleave value it is given (Settings)', () => {
    const c = chooseNext({ reviews: ['r1'], news: ['n1'], newSinceReview: 1, reviewInterleave: 1 });
    expect(c?.lane).toBe('REVIEW');
  });
});
