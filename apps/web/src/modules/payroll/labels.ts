import { useText } from '@/shared/locale';

export type ListKind = 'additions' | 'deductions';
export type RowProblem = 'blank' | 'long' | 'amount';
export type Failure = 'invalid' | 'notFound' | 'forbidden' | 'server' | 'network';

/** Every string on the pay preview screen, English and Arabic side by side. */
export function usePayrollLabels() {
  const { ar, t } = useText();

  const list = (kind: ListKind) =>
    kind === 'additions'
      ? {
          title: t('Additions', 'الاستحقاقات'),
          add: t('Add addition', 'إضافة استحقاق'),
          none: t('No additions yet.', 'لا توجد استحقاقات بعد.'),
          labelPlaceholder: t('Night shift allowance', 'بدل وردية ليلية'),
          rowLabel: (n: number) => t(`Addition ${n} label`, `بند الاستحقاق ${n}`),
          rowAmount: (n: number) => t(`Addition ${n} amount`, `مبلغ الاستحقاق ${n}`),
          remove: (n: number) => t(`Remove addition ${n}`, `حذف الاستحقاق ${n}`),
        }
      : {
          title: t('Deductions', 'الاستقطاعات'),
          add: t('Add deduction', 'إضافة استقطاع'),
          none: t('No deductions yet.', 'لا توجد استقطاعات بعد.'),
          labelPlaceholder: t('Late arrival', 'تأخير'),
          rowLabel: (n: number) => t(`Deduction ${n} label`, `بند الاستقطاع ${n}`),
          rowAmount: (n: number) => t(`Deduction ${n} amount`, `مبلغ الاستقطاع ${n}`),
          remove: (n: number) => t(`Remove deduction ${n}`, `حذف الاستقطاع ${n}`),
        };

  const rowProblem = (problem: RowProblem) => {
    switch (problem) {
      case 'blank':
        return t(
          'Enter a label, like Night shift allowance.',
          'أدخل اسم البند، مثل بدل وردية ليلية.',
        );
      case 'long':
        return t('Use 100 characters or fewer.', 'استخدم 100 حرف أو أقل.');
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
    base: t('Monthly base (EGP)', 'الراتب الأساسي الشهري (ج.م)'),
    basePlaceholder: '8,000.00',
    baseMissing: t('Enter the base salary, like 8,000.00.', 'أدخل الراتب الأساسي، مثل 8,000.00.'),
    amountPlaceholder: '300.00',
    columnLabel: t('Label', 'البند'),
    columnAmount: t('Amount (EGP)', 'المبلغ (ج.م)'),
    rowLimit: t('Up to 100 rows.', 'حتى 100 بند.'),
    summary: t('Pay summary', 'ملخص الراتب'),
    summaryEmpty: t(
      'Choose an employee and a month, then preview.',
      'اختر الموظف والشهر ثم اضغط معاينة.',
    ),
    baseLine: t('Base', 'الأساسي'),
    additionsLine: t('Additions', 'الاستحقاقات'),
    deductionsLine: t('Deductions', 'الاستقطاعات'),
    net: t('Net pay', 'صافي الراتب'),
    stale: t('Inputs changed — preview again to update.', 'تغيرت المدخلات — أعد المعاينة للتحديث.'),
    staleShort: t('Inputs changed', 'تغيرت المدخلات'),
    fixRows: t('Fix the highlighted fields first.', 'صحّح الحقول المحددة أولًا.'),
    preview: t('Preview net pay', 'معاينة صافي الراتب'),
    previewShort: t('Preview', 'معاينة'),
    previewing: t('Previewing…', 'جار المعاينة…'),
  };
}
