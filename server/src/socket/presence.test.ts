import { describe, expect, it } from 'vitest';
import { HUMAN_GRACE_MS, PresenceRegistry } from './presence.js';

const t0 = new Date('2026-11-16T05:00:00Z');
const plus = (ms: number) => new Date(t0.getTime() + ms);

describe('PresenceRegistry (§19.2 human-driven doctors)', () => {
  it('unknown doctor → bot', () => {
    expect(new PresenceRegistry().isHumanDriven('d1', t0)).toBe(false);
  });

  it('human while a Doctor View is open, for the grace period after the last one closes', () => {
    const p = new PresenceRegistry();
    p.joined('d1', 's1');
    p.joined('d1', 's2'); // two tabs
    expect(p.isHumanDriven('d1', t0)).toBe(true);
    p.left('d1', 's1', t0);
    expect(p.isHumanDriven('d1', plus(HUMAN_GRACE_MS * 10))).toBe(true); // s2 still open
    p.socketGone('s2', t0);
    expect(p.openViews('d1')).toBe(0);
    expect(p.isHumanDriven('d1', plus(HUMAN_GRACE_MS - 1))).toBe(true);
    expect(p.isHumanDriven('d1', plus(HUMAN_GRACE_MS))).toBe(false);
  });

  it('a reload inside the grace period keeps the doctor human', () => {
    const p = new PresenceRegistry();
    p.joined('d1', 's1');
    p.socketGone('s1', t0);
    p.joined('d1', 's2');
    expect(p.isHumanDriven('d1', plus(HUMAN_GRACE_MS * 2))).toBe(true);
  });

  it('leaving a room the socket never joined changes nothing; other doctors unaffected', () => {
    const p = new PresenceRegistry();
    p.joined('d1', 's1');
    p.left('d2', 's1', t0);
    p.socketGone('s9', t0);
    expect(p.isHumanDriven('d1', t0)).toBe(true);
    expect(p.isHumanDriven('d2', t0)).toBe(false);
  });
});
