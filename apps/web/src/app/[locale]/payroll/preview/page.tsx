'use client';
import { useText } from '@/shared/locale';

// Placeholder until the pay preview screen lands; the section signals readiness like the directory.
export default function Page() {
  const { t } = useText();
  return (
    <section aria-busy={false}>
      <h1>{t('Net pay preview', 'معاينة صافي الراتب')}</h1>
    </section>
  );
}
