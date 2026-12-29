'use client';
import type { CompanyRef } from '@cottonil/shared';
import { ListPicker } from '@/shared/list-picker';
import { useText } from '@/shared/locale';

/** The tab keeps the filter's company by this name: the address holds only its id. */
export const COMPANY_FILTER = 'users-company';

/** Chooses one of the group's companies, searched by the server. */
export function CompanyPicker(props: {
  value: CompanyRef | null;
  onChange: (next: CompanyRef) => void;
  placeholder: string;
  /** Another name than "Company", which on every screen is the one being worked in. */
  ariaLabel?: string;
  id?: string;
  ariaDescribedBy?: string;
  required?: boolean;
  disabled?: boolean;
  inDialog?: boolean;
}) {
  const { t } = useText();
  return (
    <ListPicker<CompanyRef>
      ariaLabel={t('Company', 'الشركة')}
      {...props}
      path="admin/companies"
      searchPlaceholder={t('Company name, like Cottonil', 'اسم الشركة، مثل قطونيل')}
      copy={{
        failed: t('Could not load companies.', 'تعذر تحميل الشركات.'),
        noMatch: t('No companies found', 'لا توجد شركات مطابقة'),
        emptyTitle: t('No companies yet', 'لا توجد شركات بعد'),
        emptyBody: t('Add the first one under Companies.', 'أضف أول شركة من صفحة الشركات.'),
      }}
    />
  );
}
