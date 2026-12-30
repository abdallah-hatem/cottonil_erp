import type {
  IncentiveBasis,
  IncentiveTrigger,
  PenaltyAction,
  RecordStatus,
  RepetitionWindow,
} from '@cottonil/shared';
import { useText } from '@/shared/locale';

/** The words for penalties, incentives and their rules, English and Arabic side by side. */
export function useRecordText() {
  const { t } = useText();
  const actions: Record<PenaltyAction, string> = {
    NOTICE: t('Notice', 'لفت نظر'),
    WARNING: t('Written warning', 'إنذار كتابي'),
    DEDUCT_DAYS: t('Deduct days of pay', 'خصم أيام من الأجر'),
    SUSPENSION: t('Suspension without pay', 'إيقاف عن العمل بدون أجر'),
    DISMISSAL: t('Dismissal', 'الفصل من الخدمة'),
  };
  const statuses: Record<RecordStatus, string> = {
    PENDING: t('Pending', 'قيد المراجعة'),
    APPROVED: t('Approved', 'معتمد'),
    CANCELLED: t('Cancelled', 'ملغى'),
  };
  const bases: Record<IncentiveBasis, string> = {
    FIXED: t('Fixed amount', 'مبلغ ثابت'),
    DAYS: t('Days of pay', 'أيام من الأجر'),
    PERCENT: t('Percent of basic salary', 'نسبة من الأجر الأساسي'),
  };
  const triggers: Record<IncentiveTrigger, string> = {
    MANUAL: t('Granted by HR', 'تمنحه الموارد البشرية'),
    PERFECT_ATTENDANCE: t(
      'Automatic: no absence, unpaid leave or lateness',
      'تلقائي: بلا غياب أو إجازة بدون أجر أو تأخير',
    ),
  };
  const windows: Record<RepetitionWindow, string> = {
    CALENDAR_YEAR: t('The calendar year', 'السنة الميلادية'),
    ROLLING_12_MONTHS: t('The last 12 months', 'آخر 12 شهرًا'),
  };
  const level = (n: number) =>
    t(
      ['1st time', '2nd time', '3rd time', '4th time', '5th time'][n - 1] ?? `${n}th time`,
      ['المرة الأولى', 'المرة الثانية', 'المرة الثالثة', 'المرة الرابعة', 'المرة الخامسة'][n - 1] ??
        `المرة ${n}`,
    );
  return { actions, statuses, bases, triggers, windows, level };
}
