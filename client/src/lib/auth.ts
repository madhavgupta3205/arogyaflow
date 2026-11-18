// §11.1: JWT (8 h) kept in localStorage; redirect by role. Pure helpers + storage.
import type { Role } from './domain';

export function roleHome(role: Role): string {
  switch (role) {
    case 'STAFF':
      return '/staff';
    case 'DOCTOR':
      return '/doctor';
    case 'TECHNICIAN':
      return '/diagnostics';
  }
}

const TOKEN_KEY = 'arogya.token';
let memoryToken: string | null = null;

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? memoryToken;
  } catch {
    return memoryToken;
  }
}

export function setToken(token: string | null): void {
  memoryToken = token;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked: the token lasts for this page only.
  }
}

/**
 * What a route guard shows for the session check (/auth/me):
 * no token → login; a user → ready; a failed check (not 401) → error; else checking.
 * A 401 clears the token (api/client), so it ends at login, never at error.
 */
export type SessionGate = 'login' | 'checking' | 'error' | 'ready';

export function sessionGate(s: {
  token: string | null;
  hasUser: boolean;
  isError: boolean;
}): SessionGate {
  if (!s.token) return 'login';
  if (s.hasUser) return 'ready';
  if (s.isError) return 'error';
  return 'checking';
}
