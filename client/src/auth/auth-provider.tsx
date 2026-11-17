import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { onUnauthorized } from '@/api/client';
import { useMe } from '@/api/queries';
import type { User } from '@/api/types';
import { AuthContext, type AuthState } from './auth-context';
import { getToken, setToken } from '@/lib/auth';
import { qk } from '@/lib/socket-invalidation';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [token, setTokenState] = React.useState<string | null>(() => getToken());
  const me = useMe(token !== null);

  const signOut = React.useCallback(() => {
    setToken(null);
    setTokenState(null);
    qc.clear();
    void navigate('/login', { replace: true });
  }, [qc, navigate]);

  React.useEffect(() => onUnauthorized(signOut), [signOut]);

  const signIn = React.useCallback(
    (t: string, user: User) => {
      setToken(t);
      qc.setQueryData(qk.me, user);
      setTokenState(t);
    },
    [qc],
  );

  const value: AuthState = {
    token,
    user: token ? (me.data ?? null) : null,
    checking: token !== null && me.isPending,
    signIn,
    signOut,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
