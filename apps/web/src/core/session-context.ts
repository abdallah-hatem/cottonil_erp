import { createContext, useContext } from 'react';
import type { Session } from '@cottonil/shared';
import type { useSession } from './use-session';

/** Who is signed in, and what they may do about it, for the screens inside the shell. */
export type SignedIn = Omit<ReturnType<typeof useSession>, 'actor'> & { actor: Session };
export const SessionContext = createContext<SignedIn | null>(null);

export function useSignedIn(): SignedIn {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSignedIn is for screens inside the workspace');
  return session;
}
