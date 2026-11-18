import * as React from 'react';
import type { User } from '@/api/types';

export interface AuthState {
  token: string | null;
  user: User | null;
  /** The check failed for a reason other than 401 (server down, network). */
  isError: boolean;
  /** Check the session again now. */
  refetch: () => void;
  signIn: (token: string, user: User) => void;
  signOut: () => void;
}

export const AuthContext = React.createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const v = React.useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
