import { describe, expect, it } from 'vitest';
import { sessionGate } from './auth';

// Prompt 5 review: a failed /auth/me left RequireRole / HomeRedirect rendering nothing.
describe('sessionGate (§11.1 route guards)', () => {
  it('no token → login', () => {
    expect(sessionGate({ token: null, hasUser: false, isError: false })).toBe('login');
    expect(sessionGate({ token: null, hasUser: false, isError: true })).toBe('login');
  });
  it('token, check pending → checking (a loading line, not a blank page)', () => {
    expect(sessionGate({ token: 't', hasUser: false, isError: false })).toBe('checking');
  });
  it('token, check failed (not 401) → error', () => {
    expect(sessionGate({ token: 't', hasUser: false, isError: true })).toBe('error');
  });
  it('a known user wins over a later failed re-check', () => {
    expect(sessionGate({ token: 't', hasUser: true, isError: false })).toBe('ready');
    expect(sessionGate({ token: 't', hasUser: true, isError: true })).toBe('ready');
  });
});
