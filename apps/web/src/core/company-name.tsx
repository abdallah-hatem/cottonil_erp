'use client';
import type { Session } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { ListPicker } from '@/shared/list-picker';
import { localName, useText } from '@/shared/locale';
import type { useSession } from './use-session';

/**
 * The company every record on screen belongs to (§5), always in the top bar. A super admin changes
 * it here and lands on `home`, the page of the section they are in: never on a record of the
 * company they left.
 */
export function CompanyName({
  actor,
  session,
  home,
}: {
  actor: Session;
  session: ReturnType<typeof useSession>;
  home: string;
}) {
  const { t, ar } = useText();
  const { company } = actor;
  const name = localName(company, ar);
  if (!actor.permissions.includes('admin'))
    return (
      <div className="flex company" title={name}>
        <Icon name="companies" />
        <span className="srOnly">{t('Company', 'الشركة')}: </span>
        <bdi className="words">{name}</bdi>
      </div>
    );
  return (
    <div className="field company coPick" title={name}>
      <Icon name="companies" />
      <ListPicker
        path="admin/companies"
        value={company}
        ariaLabel={t('Company', 'الشركة')}
        placeholder={t('Choose a company', 'اختر شركة')}
        searchPlaceholder={t('Company name, like Cottonil', 'اسم الشركة، مثل قطونيل')}
        disabled={session.busy}
        copy={{
          failed: t('Could not load companies.', 'تعذر تحميل الشركات.'),
          noMatch: t('No companies found', 'لا توجد شركات مطابقة'),
          emptyTitle: t('No companies yet', 'لا توجد شركات بعد'),
          emptyBody: t('Add the first one under Companies.', 'أضف أول شركة من صفحة الشركات.'),
        }}
        onChange={(next) => {
          if (next.id !== company.id) void session.switchCompany(next.id, home);
        }}
      />
    </div>
  );
}
