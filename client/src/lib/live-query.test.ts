import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isUnauthorized, LIVE_LIST, LIVE_SEARCH } from './live-query';

const queries = readFileSync(path.resolve(import.meta.dirname, '../api/queries.ts'), 'utf8');
const hook = (name: string) => {
  const m = queries.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n}`));
  if (!m) throw new Error(`${name} not found`);
  return m[0];
};

// Prompt 5 review: the Check-in pending-tests list didn't refresh like the other live
// lists. §15 socket events stay the main trigger; the interval is the safety net.
describe('live lists share one refetch interval', () => {
  it('check-in search uses the live-list interval', () => {
    expect(LIVE_LIST.refetchInterval).toBe(60_000);
    expect(LIVE_SEARCH.refetchInterval).toBe(LIVE_LIST.refetchInterval);
  });
  it.each(['useQueue', 'useRoster', 'useHandoff'])('%s is a live list', (name) => {
    expect(hook(name)).toContain('...LIVE');
  });
  it('useVisitSearch is a live list', () => {
    expect(hook('useVisitSearch')).toContain('...LIVE_SEARCH');
  });
});

describe('session check errors', () => {
  it('only a 401 counts as signed out', () => {
    expect(isUnauthorized({ status: 401 })).toBe(true);
    expect(isUnauthorized({ status: 500 })).toBe(false);
    expect(isUnauthorized({ status: 0 })).toBe(false);
    expect(isUnauthorized(new Error('x'))).toBe(false);
    expect(isUnauthorized(null)).toBe(false);
  });
});
