import { Workspace } from '@/core/workspace';
import { NewHire } from '@/modules/hr';
export const metadata = { title: 'Cottonil · New hire' };
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <Workspace arabic={locale === 'ar'}>
      <NewHire />
    </Workspace>
  );
}
