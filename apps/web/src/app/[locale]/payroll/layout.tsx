import { cookies } from 'next/headers';
import { Workspace } from '@/core/workspace';
import { getServerSession } from '@/lib/server-session';

export default async function PayrollLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const [session, store] = await Promise.all([getServerSession(), cookies()]);
  const initialDark = store.get('cottonil_theme')?.value === 'dark';
  return (
    <Workspace arabic={locale === 'ar'} initialActor={session} initialDark={initialDark}>
      {children}
    </Workspace>
  );
}
