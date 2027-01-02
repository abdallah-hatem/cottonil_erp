import type { Condition, FileKind, FilterField, StartState } from '@cottonil/shared';
import { useText } from '@/shared/locale';
export function useLabels() {
  const { t, ar } = useText();
  const fields: Record<FilterField, string> = {
    nationalId: t('National ID', 'الرقم القومي'),
    fullName: t('Employee name', 'اسم الموظف'),
    code: t('Employee code', 'كود الموظف'),
    department: t('Department', 'القسم'),
    departmentId: t('Department', 'القسم'),
    jobTitle: t('Job title', 'المسمى الوظيفي'),
    startDate: t('Hire date', 'تاريخ التعيين'),
    birthDate: t('Date of birth', 'تاريخ الميلاد'),
    age: t('Age', 'العمر'),
    status: t('Status', 'الحالة'),
    levelId: t('Level', 'المستوى'),
    absent: t('Absent', 'غائب'),
    late: t('Late', 'متأخر'),
    lateMinutes: t('Late minutes', 'دقائق التأخير'),
    missingPunchOut: t('Missing punch out', 'بصمة انصراف ناقصة'),
    leftEarly: t('Left early', 'انصرف مبكرًا'),
    earlyMinutes: t('Early leave minutes', 'دقائق الانصراف المبكر'),
    onLeave: t('On leave', 'في إجازة'),
    noFingerprintId: t('No fingerprint ID', 'ليس له رقم بصمة'),
  };
  const ops: Record<Condition, string> = {
    equals: t('Equals', 'يساوي'),
    notEquals: t('Does not equal', 'لا يساوي'),
    startsWith: t('Starts with', 'يبدأ بـ'),
    endsWith: t('Ends with', 'ينتهي بـ'),
    contains: t('Contains', 'يحتوي على'),
    oneOf: t('Is one of', 'واحد من'),
    less: t('Less than', 'أقل من'),
    greater: t('Greater than', 'أكبر من'),
    before: t('Before', 'قبل'),
    after: t('After', 'بعد'),
    atLeast: t('At least', 'على الأقل'),
    between: t('Between', 'بين'),
  };
  const states: Record<StartState, string> = {
    started: t('Started', 'باشر العمل'),
    upcoming: t('Upcoming', 'لم يبدأ بعد'),
    left: t('Left', 'ترك العمل'),
  };
  // Western digits in both languages, as money and the payroll screens show them.
  const locale = ar ? 'ar-EG-u-nu-latn' : 'en-GB';
  /** A calendar date (`2025-01-01`) → `1 Jan 2025`. */
  const date = (value: string) =>
    new Date(value).toLocaleDateString(locale, {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  /** A moment (ISO time) on the Cairo clock → `19 Dec 2026, 14:05`. */
  const dateTime = (value: string) =>
    new Date(value).toLocaleString(locale, {
      timeZone: 'Africa/Cairo',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  /** The employee details page. */
  const employeeHref = (id: string) => '/' + (ar ? 'ar' : 'en') + '/hr/employees/' + id;
  return { ar, t, fields, ops, states, date, dateTime, employeeHref };
}

/** What each paper HR keeps is called. */
export function useFileLabels() {
  const { t } = useText();
  const kinds: Record<FileKind, string> = {
    idCardFront: t('ID card · front', 'البطاقة · الأمام'),
    idCardBack: t('ID card · back', 'البطاقة · الخلف'),
    birthCertificate: t('Birth certificate', 'شهادة الميلاد'),
    militaryCertificate: t('Military certificate', 'شهادة الخدمة العسكرية'),
    workPermit: t('Work permit', 'تصريح العمل'),
    insurancePrint: t('Insurance print', 'برنت التأمينات'),
    proofOfResidence: t('Proof of residence', 'إثبات محل الإقامة'),
    healthCertificate: t('Health certificate', 'الشهادة الصحية'),
  };
  return { kinds };
}
