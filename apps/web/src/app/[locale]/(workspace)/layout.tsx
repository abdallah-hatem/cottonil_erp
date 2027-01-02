import { cookies } from 'next/headers';
import { Workspace } from '@/core/workspace';
import { getServerSession } from '@/lib/server-session';

/** One shell for every signed-in screen, so moving between areas never unmounts it. */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const [session, store] = await Promise.all([getServerSession(), cookies()]);
  return (
    <Workspace
      initialActor={session}
      initialDark={store.get('cottonil_theme')?.value === 'dark'}
      initialClosed={store.get('cottonil_menu')?.value}
    >
      {children}
    </Workspace>
  );
}
