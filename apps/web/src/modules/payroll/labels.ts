import { formatAmount, payBaseMax, type PayItemKind } from '@cottonil/shared';
import { useText } from '@/shared/locale';

export type ListKind = 'additions' | 'deductions';
export type RowProblem = 'type' | 'amount';
export type Failure = 'invalid' | 'type' | 'notFound' | 'forbidden' | 'server' | 'network';

/** The list kind a pay item type belongs to (§4). */
export const kindOf = (list: ListKind): PayItemKind =>
  list === 'additions' ? 'ADDITION' : 'DEDUCTION';

/**
 * How a pay item kind reads (§4), on the types screen and the preview. Arabic uses the school ERP's
 * pair everywhere: إضافة / الإضافات and خصم / الخصومات, as in the screen's name.
 */
export function useKindText() {
  const { t } = useText();
  return {
    name: (kind: PayItemKind) =>
      kind === 'ADDITION' ? t('Addition', 'إضافة') : t('Deduction', 'خصم'),
    hint: (kind: PayItemKind) =>
      kind === 'ADDITION'
        ? t('Adds to net pay', 'يضاف إلى صافي الراتب')
        : t('Taken from net pay', 'يخصم من صافي الراتب'),
  };
}

/** Every string on the pay preview screen, English and Arabic side by side. */
export function usePayrollLabels() {
  const { ar, t } = useText();

  const list = (kind: ListKind) =>
    kind === 'additions'
      ? {
          title: t('Additions', 'الإضافات'),
          add: t('Add addition', 'أضف إضافة'),
          none: t('No additions yet.', 'لا توجد إضافات بعد.'),
          typePlaceholder: t('Choose an addition', 'اختر إضافة'),
          typeSearch: t('Search additions, like Overtime', 'ابحث في الإضافات، مثل عمل إضافي'),
          noTypes: t('No addition types yet.', 'لا توجد أنواع إضافات بعد.'),
          noTypesNote: t(
            'Payroll adds addition types first, on',
            'يضيف قسم الرواتب أنواع الإضافات أولًا من شاشة',
          ),
          noMatch: t('No addition types found', 'لا توجد أنواع إضافات مطابقة'),
          failed: t('Could not load addition types.', 'تعذر تحميل أنواع الإضافات.'),
          rowType: (n: number) => t(`Addition ${n} type`, `نوع الإضافة ${n}`),
          rowAmount: (n: number) => t(`Addition ${n} amount`, `مبلغ الإضافة ${n}`),
          remove: (n: number) => t(`Remove addition ${n}`, `حذف الإضافة ${n}`),
        }
      : {
          title: t('Deductions', 'الخصومات'),
          add: t('Add deduction', 'أضف خصمًا'),
          none: t('No deductions yet.', 'لا توجد خصومات بعد.'),
          typePlaceholder: t('Choose a deduction', 'اختر خصمًا'),
          typeSearch: t('Search deductions, like Lateness', 'ابحث في الخصومات، مثل تأخير'),
          noTypes: t('No deduction types yet.', 'لا توجد أنواع خصومات بعد.'),
          noTypesNote: t(
            'Payroll adds deduction types first, on',
            'يضيف قسم الرواتب أنواع الخصومات أولًا من شاشة',
          ),
          noMatch: t('No deduction types found', 'لا توجد أنواع خصومات مطابقة'),
          failed: t('Could not load deduction types.', 'تعذر تحميل أنواع الخصومات.'),
          rowType: (n: number) => t(`Deduction ${n} type`, `نوع الخصم ${n}`),
          rowAmount: (n: number) => t(`Deduction ${n} amount`, `مبلغ الخصم ${n}`),
          remove: (n: number) => t(`Remove deduction ${n}`, `حذف الخصم ${n}`),
        };

  const rowProblem = (problem: RowProblem) => {
    switch (problem) {
      case 'type':
        return t('Choose a type, like Overtime.', 'اختر النوع، مثل عمل إضافي.');
      default:
        return t('Enter an amount, like 300.00.', 'أدخل مبلغًا، مثل 300.00.');
    }
  };

  const failure = (kind: Failure) => {
    switch (kind) {
      case 'invalid':
        return t(
          "These amounts can't be previewed. Check the figures and try again.",
          'لا يمكن معاينة هذه المبالغ. راجع الأرقام وحاول مرة أخرى.',
        );
      case 'type':
        return t(
          'A chosen type was hidden or changed. Choose another type and preview again.',
          'تم إخفاء أو تغيير أحد الأنواع المختارة. اختر نوعًا آخر وأعد المعاينة.',
        );
      case 'notFound':
        return t('This employee no longer exists.', 'هذا الموظف لم يعد موجودًا.');
      case 'forbidden':
        return t(
          'Payroll access is required to preview pay.',
          'تتطلب معاينة الراتب صلاحيات الرواتب.',
        );
      case 'server':
        return t(
          "The server couldn't preview this right now. Try again.",
          'تعذرت المعاينة على الخادم الآن. حاول مرة أخرى.',
        );
      default:
        return t(
          "Couldn't reach the server. Check your connection and preview again.",
          'تعذر الاتصال بالخادم. تحقق من الاتصال وأعد المعاينة.',
        );
    }
  };

  return {
    ar,
    t,
    list,
    rowProblem,
    failure,
    title: t('Net pay preview', 'معاينة صافي الراتب'),
    intro: t(
      'Preview only — nothing is saved, approved or paid.',
      'معاينة فقط — لا يتم حفظ أو اعتماد أو صرف أي مبلغ.',
    ),
    stepEmployee: t('Employee and month', 'الموظف والشهر'),
    stepBase: t('Base salary', 'الراتب الأساسي'),
    employee: t('Employee', 'الموظف'),
    employeePlaceholder: t('Choose an employee', 'اختر موظفًا'),
    employeeSearch: t('Name or code, like EMP-1001', 'الاسم أو الكود، مثل EMP-1001'),
    employeeMissing: t('Choose the employee to preview.', 'اختر الموظف المراد معاينته.'),
    month: t('Month', 'الشهر'),
    monthPlaceholder: t('Choose a month', 'اختر الشهر'),
    monthMissing: t(
      'Choose a full month, like December 2026.',
      'اختر شهرًا كاملًا، مثل ديسمبر 2026.',
    ),
    monthBeforeStart: t(
      'This employee had not started work by the end of this month. Choose a later month.',
      'لم يكن هذا الموظف قد بدأ العمل حتى نهاية هذا الشهر. اختر شهرًا لاحقًا.',
    ),
    base: t('Monthly base (EGP)', 'الراتب الأساسي الشهري (ج.م)'),
    basePlaceholder: '8,000.00',
    baseMissing: t('Enter the base salary, like 8,000.00.', 'أدخل الراتب الأساسي، مثل 8,000.00.'),
    baseOutOfRange: t(
      `Enter a base from 0.01 to ${formatAmount(payBaseMax)}.`,
      `أدخل راتبًا أساسيًا من 0.01 إلى ${formatAmount(payBaseMax)}.`,
    ),
    amountPlaceholder: '300.00',
    columnType: t('Type', 'النوع'),
    typesScreen: t('Additions & deductions', 'الإضافات والخصومات'),
    columnAmount: t('Amount (EGP)', 'المبلغ (ج.م)'),
    rowLimit: t('Up to 100 rows.', 'حتى 100 بند.'),
    summary: t('Pay summary', 'ملخص الراتب'),
    summaryEmpty: t(
      'Choose an employee and a month, then preview.',
      'اختر الموظف والشهر ثم اضغط معاينة.',
    ),
    baseLine: t('Base', 'الأساسي'),
    additionsLine: t('Additions', 'الإضافات'),
    deductionsLine: t('Deductions', 'الخصومات'),
    net: t('Net pay', 'صافي الراتب'),
    stale: t('Inputs changed — preview again to update.', 'تغيرت المدخلات — أعد المعاينة للتحديث.'),
    staleShort: t('Inputs changed', 'تغيرت المدخلات'),
    fixRows: t('Fix the highlighted fields first.', 'صحّح الحقول المحددة أولًا.'),
    preview: t('Preview net pay', 'معاينة صافي الراتب'),
    previewShort: t('Preview', 'معاينة'),
    previewing: t('Previewing…', 'جار المعاينة…'),
  };
}
