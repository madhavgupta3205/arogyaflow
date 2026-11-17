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
