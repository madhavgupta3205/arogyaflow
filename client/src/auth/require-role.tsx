import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { Role } from '@/lib/domain';
import { roleHome } from '@/lib/auth';
import { useAuth } from './auth-context';

/** Route guard: no session → /login; another role → that role's home (§11.1). */
export function RequireRole({ role }: { role: Role }) {
  const { token, user, checking } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (checking || !user) return null;
  if (user.role !== role) return <Navigate to={roleHome(user.role)} replace />;
  return <Outlet />;
}

/** `/` → the signed-in user's home, else the login page. */
export function HomeRedirect() {
  const { token, user, checking } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  if (checking || !user) return null;
  return <Navigate to={roleHome(user.role)} replace />;
}
