import { describe, expect, it } from 'vitest';
import { isOrderDrawerOpen, markOrderDrawerOpen } from './open-order-drawers';

describe('open order drawers (error inline vs toast)', () => {
  it('open while marked, closed after the cleanup', () => {
    expect(isOrderDrawerOpen('a')).toBe(false);
    const close = markOrderDrawerOpen('a');
    expect(isOrderDrawerOpen('a')).toBe(true);
    expect(isOrderDrawerOpen('b')).toBe(false);
    close();
    expect(isOrderDrawerOpen('a')).toBe(false);
  });

  it('counts overlapping mounts (React StrictMode) and ignores a double cleanup', () => {
    const first = markOrderDrawerOpen('a');
    const second = markOrderDrawerOpen('a');
    first();
    first();
    expect(isOrderDrawerOpen('a')).toBe(true);
    second();
    expect(isOrderDrawerOpen('a')).toBe(false);
  });
});
