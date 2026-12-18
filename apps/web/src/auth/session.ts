import { createContext, useContext } from 'react';
import type { SessionInfo } from '@codelabs-pos/shared';

export interface SessionContextValue {
  session: SessionInfo | null;
  setSession: (session: SessionInfo | null) => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSessionContext(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('Falta SessionProvider');
  return value;
}

/** Sesión actual en pantallas protegidas por RequireSession. */
export function useSession(): SessionInfo {
  const { session } = useSessionContext();
  if (!session) throw new Error('La pantalla necesita una sesión');
  return session;
}

/** El panel pide contraseña: con PIN no se entra, sea cual sea el rol. */
export function canUseAdmin(session: SessionInfo): boolean {
  return !session.isPinMode && session.user.role !== 'CAJERO';
}
