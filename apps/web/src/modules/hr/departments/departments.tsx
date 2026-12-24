'use client';
import Link from 'next/link';
import { Icon } from '@/shared/icon';
import { ListManager } from '@/shared/list-manager';
import { useText } from '@/shared/locale';

/** HR's departments (§4): add, rename, hide and show. A new hire chooses one of the shown ones. */
export function Departments() {
  const { t, ar } = useText();
  return (
    <ListManager
      actions={
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/employees'}>
          <Icon name="users" />
          {t('Employees', 'الموظفون')}
        </Link>
      }
      path="hr/departments"
      code="DEPARTMENT"
      copy={{
        title: t('Departments', 'الأقسام'),
        description: t(
          'The departments a new hire can join. Hide one to stop new hires choosing it; employees already in it keep it.',
          'الأقسام التي يمكن تعيين الموظفين الجدد بها. أخفِ القسم لإيقاف اختياره للتعيينات الجديدة، ويبقى للموظفين الحاليين.',
        ),
        add: t('Add department', 'إضافة قسم'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search departments', 'البحث في الأقسام'),
        searchPlaceholder: t('Name, like Sewing', 'الاسم، مثل الخياطة'),
        noMatch: t('No matching departments', 'لا توجد أقسام مطابقة'),
        emptyTitle: t('No departments yet', 'لا توجد أقسام بعد'),
        emptyBody: t(
          'Add the first department so new hires can be assigned to it.',
          'أضف أول قسم ليمكن تعيين الموظفين الجدد به.',
        ),
        taken: t('Another department already has this name.', 'يوجد قسم آخر بهذا الاسم.'),
        placeholders: { en: t('Sewing', 'Sewing'), ar: t('الخياطة', 'الخياطة') },
        failed: t('Could not load departments.', 'تعذر تحميل الأقسام.'),
      }}
    />
  );
}
