import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/page-state';
import { useStaffT } from '@/i18n/use-staff-t';
import type { Role } from '@/lib/domain';
import { roleHome, sessionGate } from '@/lib/auth';
import { useAuth, type AuthState } from './auth-context';

/**
 * While /auth/me is pending: one loading line. When it fails with anything but 401
 * (server down, network): an error with Retry and Sign out; it also retries by itself.
 */
function SessionCheck({ auth }: { auth: AuthState }) {
  const t = useStaffT();
  return (
    <main className="min-h-screen bg-background p-6 text-foreground">
      {auth.isError ? (
        <ErrorState
          message={t('session.error')}
          onRetry={auth.refetch}
          actions={
            <Button variant="ghost" size="sm" onClick={auth.signOut}>
              {t('common.signOut')}
            </Button>
          }
        />
      ) : (
        // Same place as the ErrorState line, so the page doesn't jump between states.
        <p role="status" className="px-4 py-8 text-center text-base text-muted-foreground">
          {t('session.checking')}
        </p>
      )}
    </main>
  );
}

function gateOf(auth: AuthState) {
  return sessionGate({ token: auth.token, hasUser: auth.user !== null, isError: auth.isError });
}

/** Route guard: no session → /login; another role → that role's home (§11.1). */
export function RequireRole({ role }: { role: Role }) {
  const auth = useAuth();
  const location = useLocation();
  const gate = gateOf(auth);
  if (gate === 'login') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (gate !== 'ready' || !auth.user) return <SessionCheck auth={auth} />;
  if (auth.user.role !== role) return <Navigate to={roleHome(auth.user.role)} replace />;
  return <Outlet />;
}

/** `/` → the signed-in user's home, else the login page. */
export function HomeRedirect() {
  const auth = useAuth();
  const gate = gateOf(auth);
  if (gate === 'login') return <Navigate to="/login" replace />;
  if (gate !== 'ready' || !auth.user) return <SessionCheck auth={auth} />;
  return <Navigate to={roleHome(auth.user.role)} replace />;
}
