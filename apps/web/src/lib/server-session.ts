import { cookies } from 'next/headers';
import type { ApiResponse, Session } from '@cottonil/shared';

export async function getServerSession(): Promise<Session | null> {
  const store = await cookies();
  const cookieHeader = store
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  if (!cookieHeader) return null;

  const origin = process.env.API_ORIGIN || 'http://127.0.0.1:4201';
  try {
    const res = await fetch(origin + '/api/v1/auth/me', {
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = (await res.json()) as ApiResponse<Session>;
    return body.data ?? null;
  } catch {
    return null;
  }
}
