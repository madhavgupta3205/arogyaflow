import { describe, expect, it } from 'vitest';
import { splitNewLane, TV_NEXT_TOKENS } from './tvBoard.js';

describe('splitNewLane (§11.6, pure)', () => {
  it('splits by band and keeps the computed order (capped Routine stays in General, on top)', () => {
    const ordered = [
      { t: 'M-009', band: 'ROUTINE' }, // capped (§7.2): first in the computed order
      { t: 'M-010', band: 'URGENT' },
      { t: 'M-011', band: 'PRIORITY' },
      { t: 'M-012', band: 'URGENT' },
      { t: 'M-013', band: 'ROUTINE' },
    ];
    const s = splitNewLane(ordered);
    expect(s.urgent.map((v) => v.t)).toEqual(['M-010', 'M-012']);
    expect(s.general.map((v) => v.t)).toEqual(['M-009', 'M-011', 'M-013']);
  });

  it('caps each block at the next 8 tokens', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ band: i % 2 ? 'URGENT' : 'ROUTINE' }));
    const s = splitNewLane(many);
    expect(TV_NEXT_TOKENS).toBe(8);
    expect(s.urgent).toHaveLength(8);
    expect(s.general).toHaveLength(8);
  });
});
