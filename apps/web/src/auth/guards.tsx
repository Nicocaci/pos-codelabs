import { Navigate, Outlet } from 'react-router';
import { canUseAdmin, useSessionContext } from './session';

export function RequireSession() {
  const { session } = useSessionContext();
  return session ? <Outlet /> : <Navigate to="/login" replace />;
}

export function RequireAdmin() {
  const { session } = useSessionContext();
  if (!session) return <Navigate to="/login" replace />;
  return canUseAdmin(session) ? <Outlet /> : <Navigate to="/pos" replace />;
}

export function HomeRedirect() {
  const { session } = useSessionContext();
  if (!session) return <Navigate to="/login" replace />;
  return <Navigate to={canUseAdmin(session) ? '/admin' : '/pos'} replace />;
}
