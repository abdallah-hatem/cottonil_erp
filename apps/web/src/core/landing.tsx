import { redirect } from 'next/navigation';
import type { Permission } from '@cottonil/shared';
import { getServerSession } from '@/lib/server-session';
import { homeFor } from './navigation';

/**
 * The ways in (`/en`, `/en/hr`, `/en/payroll`): on to the area asked for, else the first one the
 * operator may use (§1). When the server does not know the session, or the operator has no area,
 * the workspace around this page shows what fits: checking, sign-in, or no access.
 */
export function landing(asked?: Permission) {
  return async function Landing({ params }: { params: Promise<{ locale: string }> }) {
    const [{ locale }, session] = await Promise.all([params, getServerSession()]);
    const home = session && homeFor(session.permissions, locale === 'ar', asked);
    if (home) redirect(home);
    return null;
  };
}
