import type { PayrollFlag, PayrollStatus } from '@cottonil/shared';
import { useText } from './locale';

/** How a payroll month's status and a line's flags read, for payroll and accounting alike. */
export function usePayrollWords() {
  const { t } = useText();
  const statuses: Record<PayrollStatus | 'NONE', string> = {
    NONE: t('Not started', 'لم يبدأ'),
    DRAFT: t('Draft', 'مسودة'),
    APPROVED: t('Approved — with accounting', 'معتمد — لدى الحسابات'),
    PAID: t('Paid', 'مدفوع'),
  };
  const flags: Record<PayrollFlag, string> = {
    MISSING_PUNCH: t('A day with one punch to check', 'يوم ببصمة واحدة يحتاج مراجعة'),
    NO_ATTENDANCE: t('No attendance recorded', 'لا يوجد حضور مسجل'),
    PENDING_RECORDS: t(
      'Penalties or incentives await a decision',
      'جزاءات أو حوافز بانتظار القرار',
    ),
    DEDUCTIONS_CAPPED: t('Deductions exceeded the salary', 'تجاوزت الخصومات الأجر'),
    NET_FLOORED: t(
      'Deductions exceeded the pay: net set to zero',
      'تجاوزت الاستقطاعات الأجر: الصافي صفر',
    ),
  };
  return { statuses, flags };
}
