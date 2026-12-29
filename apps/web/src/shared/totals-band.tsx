'use client';
import type { PayrollTotals } from '@cottonil/shared';
import { useText } from './locale';
import { Money } from './money';

/** The figures across the top of a run (and accounting's month). */
export function TotalsBand({ totals }: { totals: PayrollTotals }) {
  const { t } = useText();
  const items: [string, number, string?][] = [
    [t('Gross pay', 'إجمالي الأجر'), totals.gross],
    [t('Attendance & penalty deductions', 'خصومات الحضور والجزاءات'), totals.deductions, 'neg'],
    [
      t('Social insurance (employees)', 'التأمينات (حصة العاملين)'),
      totals.employeeInsurance,
      'neg',
    ],
    [t('Salary tax', 'ضريبة كسب العمل'), totals.incomeTax, 'neg'],
    [t('Martyrs’ fund', 'صندوق الشهداء'), totals.martyrFund, 'neg'],
    [t('Other deductions', 'استقطاعات أخرى'), totals.otherDeductions, 'neg'],
    [t('Net pay', 'صافي الأجر'), totals.net, 'net'],
    [t('Company insurance share', 'حصة الشركة في التأمينات'), totals.employerInsurance],
  ];
  return (
    <div className="prTotals">
      <div className="box prTotal">
        <span className="muted">{t('Employees', 'الموظفون')}</span>
        <strong dir="ltr">{totals.employees}</strong>
      </div>
      {items.map(([label, value, tone]) => (
        <div key={label} className="box prTotal" data-tone={tone}>
          <span className="muted">{label}</span>
          <strong>
            <Money value={value} />
          </strong>
        </div>
      ))}
    </div>
  );
}
