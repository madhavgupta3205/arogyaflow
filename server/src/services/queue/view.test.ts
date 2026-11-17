import { describe, expect, it } from 'vitest';
import { annotateLane } from './view.js';

describe('annotateLane (§7.7 per row, pure)', () => {
  it('ahead = position; first is NEXT; ranges grow; paused with no doctors', () => {
    const rows = annotateLane(['a', 'b', 'c'], 5, 2);
    expect(rows.map((r) => [r.row, r.ahead])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ]);
    expect(rows[0]!.estimate).toEqual({ kind: 'NEXT' });
    expect(rows[1]!.estimate).toEqual({ kind: 'RANGE', estimate: 3, min: 0, max: 5 });
    expect(rows[2]!.estimate).toEqual({ kind: 'RANGE', estimate: 5, min: 5, max: 5 });
    expect(annotateLane(['a', 'b'], 5, 0).every((r) => r.estimate.kind === 'PAUSED')).toBe(true);
    expect(annotateLane([], 5, 1)).toEqual([]);
  });
});
