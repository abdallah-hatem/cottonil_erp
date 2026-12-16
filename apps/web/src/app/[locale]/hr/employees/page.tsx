import { Workspace } from '@/core/workspace';
import { Directory } from '@/modules/hr';
export const metadata = { title: 'Cottonil · HR' };
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <Workspace arabic={locale === 'ar'}>
      <Directory />
    </Workspace>
  );
}
