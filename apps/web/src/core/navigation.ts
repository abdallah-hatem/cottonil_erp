import type { Metadata } from 'next';
import type { Permission } from '@cottonil/shared';
import type { IconName } from '@/shared/icon';

/*
 * The app's areas and pages, in one table: the menu (sidebar, rail and drawer), the breadcrumb, the
 * tab titles and "which area opens first" all read it. Adding a screen means adding it here.
 */

export interface Words {
  en: string;
  ar: string;
}
interface Page {
  /** The address after the language: `/hr/employees`. */
  path: string;
  icon: IconName;
  label: Words;
  /** Screens under this one that have no menu entry of their own. */
  under?: { match: RegExp; label: Words; record?: boolean }[];
}
interface Area {
  /** The grant that opens the area; also the first step of its addresses. */
  grant: Permission;
  icon: IconName;
  label: Words;
  pages: [Page, ...Page[]];
}

/** In the order "the first area the operator may use" reads them (§1): HR, payroll, accounting, the group. */
export const areas: readonly Area[] = [
  {
    grant: 'hr',
    icon: 'users',
    label: { en: 'Human resources', ar: 'الموارد البشرية' },
    pages: [
      {
        path: '/hr/employees',
        icon: 'users',
        label: { en: 'Employees', ar: 'الموظفون' },
        under: [
          { match: /^\/new$/, label: { en: 'New hire', ar: 'تعيين موظف جديد' } },
          {
            match: /^\/[^/]+$/,
            label: { en: 'Employee details', ar: 'بيانات الموظف' },
            record: true,
          },
        ],
      },
      {
        path: '/hr/departments',
        icon: 'building',
        label: { en: 'Departments', ar: 'الأقسام' },
      },
      {
        path: '/hr/levels',
        icon: 'users',
        label: { en: 'Employee levels', ar: 'مستويات الموظفين' },
        under: [
          { match: /^\/[^/]+$/, label: { en: 'Level rules', ar: 'قواعد المستوى' }, record: true },
        ],
      },
      {
        path: '/hr/attendance',
        icon: 'clock',
        label: { en: 'Attendance', ar: 'الحضور والانصراف' },
        under: [
          { match: /^\/devices$/, label: { en: 'Fingerprint machines', ar: 'أجهزة البصمة' } },
        ],
      },
      {
        path: '/hr/penalties',
        icon: 'alert',
        label: { en: 'Penalties', ar: 'الجزاءات' },
      },
      {
        path: '/hr/violations',
        icon: 'book',
        label: { en: 'Penalty rules', ar: 'لائحة الجزاءات' },
      },
      {
        path: '/hr/incentives',
        icon: 'award',
        label: { en: 'Incentives', ar: 'الحوافز' },
      },
      {
        path: '/hr/incentive-types',
        icon: 'book',
        label: { en: 'Incentive rules', ar: 'لائحة الحوافز' },
      },
      {
        path: '/hr/pay-rules',
        icon: 'settings',
        label: { en: 'Attendance rules', ar: 'قواعد الحضور والخصم' },
      },
    ],
  },
  {
    grant: 'payroll',
    icon: 'money',
    label: { en: 'Payroll', ar: 'الرواتب' },
    pages: [
      {
        path: '/payroll/runs',
        icon: 'calculator',
        label: { en: 'Monthly payroll', ar: 'مسير الرواتب الشهري' },
        under: [
          { match: /^\/\d{4}-\d\d$/, label: { en: 'Payroll month', ar: 'شهر الرواتب' } },
          {
            match: /^\/\d{4}-\d\d\/[^/]+$/,
            label: { en: 'Payslip', ar: 'قسيمة الراتب' },
            record: true,
          },
        ],
      },
      {
        path: '/payroll/preview',
        icon: 'money',
        label: { en: 'Pay preview', ar: 'معاينة الراتب' },
      },
      {
        path: '/payroll/item-types',
        icon: 'plusMinus',
        label: { en: 'Additions & deductions', ar: 'الإضافات والخصومات' },
      },
    ],
  },
  {
    grant: 'accounting',
    icon: 'bank',
    label: { en: 'Accounting', ar: 'الحسابات' },
    pages: [
      {
        path: '/accounting/payroll',
        icon: 'invoice',
        label: { en: 'Payroll review', ar: 'مراجعة الرواتب' },
        under: [{ match: /^\/\d{4}-\d\d$/, label: { en: 'Payroll month', ar: 'شهر الرواتب' } }],
      },
      {
        path: '/accounting/tax-rules',
        icon: 'percent',
        label: { en: 'Tax & insurance', ar: 'الضرائب والتأمينات' },
      },
    ],
  },
  // Super admins only (§5): the companies and everyone's accounts, whichever company they work in.
  {
    grant: 'admin',
    icon: 'companies',
    label: { en: 'Group', ar: 'المجموعة' },
    pages: [
      {
        path: '/admin/companies',
        icon: 'companies',
        label: { en: 'Companies', ar: 'الشركات' },
      },
      {
        path: '/admin/users',
        icon: 'accounts',
        label: { en: 'Users', ar: 'المستخدمون' },
      },
    ],
  },
];

/** Whether an address is an Arabic page. The address decides the language: `/ar/…`. */
export const isArabicPath = (pathname: string) => pathname.split('/')[1] === 'ar';

/**
 * Where the operator lands: the area they asked for (`/en/payroll`) when they may use it, else the
 * first one they may, or `null` when they have none (§1).
 */
export function homeFor(
  permissions: readonly Permission[],
  arabic: boolean,
  asked?: string,
): string | null {
  const allowed = areas.filter(({ grant }) => permissions.includes(grant));
  const area = allowed.find(({ grant }) => grant === asked) ?? allowed[0];
  return area ? (arabic ? '/ar' : '/en') + area.pages[0].path : null;
}

/** What an address shows. Without a `page` it is a way in: `/en`, `/en/hr`, `/en/payroll`, `/en/admin`. */
export function locate(pathname: string) {
  const path = '/' + pathname.split('/').slice(2).filter(Boolean).join('/');
  for (const area of areas)
    for (const page of area.pages) {
      if (path !== page.path && !path.startsWith(page.path + '/')) continue;
      const rest = path.slice(page.path.length);
      return { area, page, under: page.under?.find(({ match }) => match.test(rest)) };
    }
  return null;
}

/** The browser tab's title for an address, in the page's language. */
export function tabTitle(pathname: string): string {
  const here = locate(pathname);
  const label = here && (here.under?.label ?? here.page.label);
  return label ? 'Cottonil · ' + label[isArabicPath(pathname) ? 'ar' : 'en'] : 'Cottonil';
}

/** A route's `generateMetadata`: its tab title in the address's language. */
export function titled(path: string) {
  return async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => ({
    title: tabTitle('/' + (await params).locale + path),
  });
}
