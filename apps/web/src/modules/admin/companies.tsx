'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Company } from '@cottonil/shared';
import { useSignedIn } from '@/core/session-context';
import { ListManager } from '@/shared/list-manager';
import { localName, useText } from '@/shared/locale';
import { useTab } from '@/shared/tab-store';
import { COMPANY_FILTER } from './company-picker';

/** The group's companies (§5): add, rename, see who works there, or go and work in one. */
export function Companies() {
  const { t, ar } = useText();
  const session = useSignedIn();
  const router = useRouter();
  const tab = useTab();
  const [saved, setSaved] = useState<Company | null>(null);
  const lang = ar ? 'ar' : 'en';
  const here = session.actor.tenantId;
  return (
    <ListManager<Company>
      path="admin/companies"
      code="COMPANY"
      hides={false}
      byName
      notice={
        <p role="status" className={saved ? 'adDone' : 'srOnly'}>
          {saved ? t(`Saved ${localName(saved, ar)}.`, `تم حفظ ${localName(saved, ar)}.`) : null}
        </p>
      }
      columns={{
        trailing: [
          {
            key: 'users',
            header: t('Active users', 'المستخدمون النشطون'),
            cell: (company) => (
              <>
                <span className="adUnit">{t('Active users: ', 'المستخدمون النشطون: ')}</span>
                <bdi>{company.users.toLocaleString('en')}</bdi>
                {company.id === here ? (
                  <span className="status adHere">{t('You are here', 'أنت هنا')}</span>
                ) : null}
              </>
            ),
          },
        ],
      }}
      menu={(company) => [
        {
          icon: 'accounts',
          label: t('Users', 'المستخدمون'),
          onSelect: () => {
            tab.write(COMPANY_FILTER, {
              id: company.id,
              nameEn: company.nameEn,
              nameAr: company.nameAr,
            });
            router.push(`/${lang}/admin/users?company=${company.id}`);
          },
        },
        ...(company.id === here
          ? []
          : [
              {
                icon: 'companies' as const,
                label: t('Work in this company', 'العمل في هذه الشركة'),
                onSelect: () => void session.switchCompany(company.id, `/${lang}/hr/employees`),
              },
            ]),
      ]}
      onSaved={(company) => {
        setSaved(company);
        // The top bar shows this one's name.
        if (company.id === here) session.refresh();
      }}
      copy={{
        title: t('Companies', 'الشركات'),
        description: t(
          'Every company in the group. Each keeps its own employees, lists and users.',
          'كل شركات المجموعة. لكل شركة موظفوها وقوائمها ومستخدموها.',
        ),
        add: t('Add company', 'إضافة شركة'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search companies', 'البحث في الشركات'),
        searchPlaceholder: t('Name, like Cottonil', 'الاسم، مثل قطونيل'),
        noMatch: t('No matching companies', 'لا توجد شركات مطابقة'),
        emptyTitle: t('No companies yet', 'لا توجد شركات بعد'),
        emptyBody: t('Add the first company.', 'أضف أول شركة.'),
        taken: t('Another company already has this name.', 'توجد شركة أخرى بهذا الاسم.'),
        placeholders: { en: 'Cottonil', ar: 'قطونيل' },
        failed: t('Could not load companies.', 'تعذر تحميل الشركات.'),
      }}
    />
  );
}
