import { cache } from 'react';
import { cookies } from 'next/headers';
import type { ApiResponse, Session } from '@cottonil/shared';

/**
 * Who is signed in, for the first paint. `null` means "not known here", not "signed out": the access
 * cookie lasts 15 minutes and the refresh cookie is only ever sent to `/api/v1/auth`, so a page
 * request cannot tell an expired session from none. The browser finds out (`core/use-session.ts`).
 * Asked once per request, however many layouts and pages need it.
 */
export const getServerSession = cache(async (): Promise<Session | null> => {
  const access = (await cookies()).get('cottonil_access')?.value;
  if (!access) return null;

  const origin = process.env.API_ORIGIN || 'http://127.0.0.1:4201';
  try {
    const res = await fetch(origin + '/api/v1/auth/me', {
      headers: { cookie: `cottonil_access=${access}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = (await res.json()) as ApiResponse<Session>;
    return body.data ?? null;
  } catch {
    return null;
  }
});
