import { Workspace } from '@/core/workspace';
import { getServerSession } from '@/lib/server-session';

export default async function HrLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getServerSession();
  return (
    <Workspace arabic={locale === 'ar'} initialActor={session}>
      {children}
    </Workspace>
  );
}
