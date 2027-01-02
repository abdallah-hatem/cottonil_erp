/*
 * The monthly payroll's contracts: what the HR, payroll and accounting routes send and answer.
 * The rules they apply live in `payroll-rules.ts`.
 */
import type {
  AttendanceFigures,
  IncentiveBasis,
  IncentiveTrigger,
  PayRules,
  PayrollFlag,
  PenaltyAction,
  RecordStatus,
  TaxRules,
  ViolationLevel,
} from './payroll-rules';

type Piastres = number;
type Days = number;
type Uuid = string;
type IsoDate = string;
type Month = string;
interface NameRef {
  id: Uuid;
  name: string;
}
interface Item extends NameRef {
  sortOrder: number;
  isActive: boolean;
}

// ── HR: pay and insurance on the employee ───────────────────────────────────

export type InsuranceStatus = 'INSURED' | 'NOT_INSURED';
export const insuranceStatuses: readonly InsuranceStatus[] = ['INSURED', 'NOT_INSURED'];
/** Egyptian social insurance numbers are digits; this bounds what HR may type. */
export const INSURANCE_NUMBER_RE = /^\d{6,15}$/;
/** The largest monthly salary or allowance, EGP 1,000,000.00. */
export const SALARY_MAX: Piastres = 100_000_000;

/**
 * An employee's pay and social insurance (HR → employee → Pay & insurance). An insured employee
 * must have an insurance number, an insured wage and the date insurance started; one who is not
 * insured has none of them.
 */
export interface EmployeePay {
  /** Monthly basic salary; null until HR sets it (the employee then stays out of payroll). */
  basicSalary: Piastres | null;
  /** Fixed monthly allowances, paid and taxed with the salary. */
  allowances: Piastres;
  insuranceStatus: InsuranceStatus;
  insuranceNumber: string | null;
  /** The monthly wage registered with the insurance authority. */
  insuredWage: Piastres | null;
  /**
   * The beginning of the insurance period, usually the first of a month. Payroll takes insurance
   * for the whole month it falls in and every later one, and none before (`insuredIn`).
   */
  insuranceStartDate: IsoDate | null;
  /** The employee's level, whose rules apply to them; null → the company's default rules. */
  levelId: Uuid | null;
  /** Their user number on the ZK fingerprint machines (1–9 digits), unique; null when not enrolled. */
  fingerprintId: string | null;
}

/** Why pay and insurance were refused (400 with this code). */
export type EmployeePayProblem = 'INSURANCE_NUMBER_REQUIRED' | 'INSURANCE_FIELDS_NOT_ALLOWED';

/** The first problem with pay and insurance, or null when they agree with the insurance status. */
export function employeePayProblem(pay: EmployeePay): EmployeePayProblem | null {
  const fields = [pay.insuranceNumber, pay.insuredWage, pay.insuranceStartDate];
  if (pay.insuranceStatus === 'INSURED')
    return fields.every((f) => f !== null && f !== '') ? null : 'INSURANCE_NUMBER_REQUIRED';
  return fields.every((f) => f === null) ? null : 'INSURANCE_FIELDS_NOT_ALLOWED';
}

/** Whether insurance is taken for `month`: insured, and the insurance period has begun by then. */
export function insuredIn(
  pay: Pick<EmployeePay, 'insuranceStatus' | 'insuranceStartDate'>,
  month: Month,
): boolean {
  return (
    pay.insuranceStatus === 'INSURED' &&
    pay.insuranceStartDate !== null &&
    pay.insuranceStartDate.slice(0, 7) <= month
  );
}

// ── HR: employee levels ─────────────────────────────────────────────────────

/** An employee level (grade). `customRules`: it has its own attendance rules. */
export interface EmployeeLevel extends Item {
  customRules: boolean;
}

/**
 * Everything a level overrides: its attendance rules (null → the company default), its penalty
 * scale per violation, and its value per incentive (in the incentive's basis).
 */
export interface LevelRules {
  level: EmployeeLevel;
  payRules: PayRules | null;
  scales: { violationId: Uuid; levels: ViolationLevel[] }[];
  incentives: { typeId: Uuid; value: number }[];
}

// ── HR: attendance ──────────────────────────────────────────────────────────

/** One row of the month's attendance sheet: the employee, and what HR recorded (or null). */
export interface AttendanceRow {
  employee: { id: Uuid; code: string; fullName: string; department: NameRef };
  month: Month;
  record:
    | (AttendanceFigures & {
        presentDays: Days;
        updatedAt: string;
        /** Built from the fingerprint punches and not edited by hand since. */
        fromPunches: boolean;
      })
    | null;
  /** The employee's user number on the fingerprint machines, or null when not enrolled. */
  fingerprintId: string | null;
  /** True once payroll approved the month: the record can no longer change. */
  locked: boolean;
}

/** Why a day has no punch; `NO_PUNCH` when nothing explains it. */
export type NoPunchReason =
  'PAID_LEAVE' | 'UNPAID_LEAVE' | 'REST_DAY' | 'NOT_ENROLLED' | 'NO_PUNCH';

/** `POST /hr/attendance/daily`: one employee's day, straight from the fingerprint punches. */
export interface DailyAttendanceRow {
  employee: { id: Uuid; code: string; fullName: string; department: NameRef };
  fingerprintId: string | null;
  /** The machine's local time, `HH:MM` (24 hours); null without a punch. */
  firstIn: string | null;
  /** Null while there is a single punch. */
  lastOut: string | null;
  /** Minutes after the shift's start, as the month sheet counts them; 0 on time or on a rest day. */
  lateMinutes: number;
  /** Minutes from the last punch out to the shift's end, counted the same way. */
  earlyMinutes: number;
  /** Null once the employee punched. */
  reason: NoPunchReason | null;
}

// ── HR: penalties and incentives ────────────────────────────────────────────

/** A violation in HR's penalty rules, with what its 1st…5th occurrence costs. */
export interface Violation extends Item {
  note: string | null;
  levels: ViolationLevel[];
}
export interface ViolationInput {
  name: string;
  note?: string | null;
  levels: ViolationLevel[];
  sortOrder?: number;
}
export interface ViolationUpdate extends Partial<ViolationInput> {
  isActive?: boolean;
}

interface EmployeeRecord {
  id: Uuid;
  employee: { id: Uuid; code: string; fullName: string };
  date: IsoDate;
  status: RecordStatus;
  note: string | null;
  cancelReason: string | null;
  createdAt: string;
}

/** A recorded penalty: the level, action and days are worked out when it is recorded. */
export interface Penalty extends EmployeeRecord {
  violation: NameRef;
  level: number;
  action: PenaltyAction;
  days: Days | null;
}
export interface PenaltyInput {
  employeeId: Uuid;
  violationId: Uuid;
  date: IsoDate;
  note?: string | null;
}

/** An incentive rule: what it is worth and whether payroll grants it by itself. */
export interface IncentiveType extends Item {
  basis: IncentiveBasis;
  /** Piastres for FIXED, days for DAYS, percent of the basic salary for PERCENT. */
  value: number;
  trigger: IncentiveTrigger;
}
export interface IncentiveTypeInput {
  name: string;
  basis: IncentiveBasis;
  value: number;
  trigger: IncentiveTrigger;
  sortOrder?: number;
}
export interface IncentiveTypeUpdate extends Partial<IncentiveTypeInput> {
  isActive?: boolean;
}

/** A granted incentive; basis and value are copied from the rule when it is recorded. */
export interface Incentive extends EmployeeRecord {
  type: NameRef;
  basis: IncentiveBasis;
  value: number;
}
export interface IncentiveInput {
  employeeId: Uuid;
  typeId: Uuid;
  date: IsoDate;
  note?: string | null;
}

// ── Payroll ─────────────────────────────────────────────────────────────────

/**
 * A month's run: DRAFT while payroll calculates and adjusts it; APPROVED locks HR's records of the
 * month and hands it to accounting, which returns it (DRAFT again) or marks it PAID.
 */
export type PayrollStatus = 'DRAFT' | 'APPROVED' | 'PAID';
export const payrollStatuses: readonly PayrollStatus[] = ['DRAFT', 'APPROVED', 'PAID'];

export interface PayrollTotals {
  employees: number;
  monthSalary: Piastres;
  deductions: Piastres;
  overtime: Piastres;
  incentives: Piastres;
  additions: Piastres;
  gross: Piastres;
  employeeInsurance: Piastres;
  employerInsurance: Piastres;
  incomeTax: Piastres;
  martyrFund: Piastres;
  otherDeductions: Piastres;
  net: Piastres;
  flagged: number;
}

/** One payslip item: a penalty, an incentive or a one-off line, with what it came to. */
export interface PayslipItem {
  /** One-off lines only: whether it added to or came off the pay. */
  kind?: 'ADDITION' | 'DEDUCTION';
  name: string;
  /** A perfect-attendance incentive: 0 for the 1st–15th, 1 for the 16th to the end. */
  half?: number;
  amount: Piastres;
  days?: Days | null;
  date?: IsoDate;
}

export interface PayrollLine {
  id: Uuid;
  employee: {
    id: Uuid;
    code: string;
    fullName: string;
    department: NameRef;
    jobTitle: string;
    /** The level at calculation; null → the company's default rules. */
    level: NameRef | null;
  };
  basicSalary: Piastres;
  allowances: Piastres;
  monthSalary: Piastres;
  dayValue: Piastres;
  /** Days of the month before the start date (a mid-month joiner), and the pay they take off. */
  daysBeforeStart: number;
  beforeStartAmount: Piastres;
  /** Days of the month after the last working day (a mid-month leaver), and the pay they take off. */
  daysAfterEnd: number;
  afterEndAmount: Piastres;
  workDays: number | null;
  presentDays: Days | null;
  absentDays: Days;
  absenceAmount: Piastres;
  paidLeaveDays: Days;
  unpaidLeaveDays: Days;
  unpaidLeaveAmount: Piastres;
  lateMinutes: number;
  /** Late days beyond the grace that cost something. */
  lateDaysCounted: number;
  latenessDays: Days;
  latenessAmount: Piastres;
  earlyMinutes: number;
  earlyDaysCounted: number;
  earlyLeaveDays: Days;
  earlyLeaveAmount: Piastres;
  missingPunchDays: number;
  penaltyDays: Days;
  penaltyAmount: Piastres;
  overtimeMinutes: number;
  overtimeDaysCounted: number;
  overtimeDays: Days;
  overtimeAmount: Piastres;
  incentiveAmount: Piastres;
  additions: Piastres;
  gross: Piastres;
  insuranceStatus: InsuranceStatus;
  insuranceNumber: string | null;
  insuredWage: Piastres;
  employeeInsurance: Piastres;
  employerInsurance: Piastres;
  taxable: Piastres;
  incomeTax: Piastres;
  martyrFund: Piastres;
  otherDeductions: Piastres;
  net: Piastres;
  flags: PayrollFlag[];
  details: { penalties: PayslipItem[]; incentives: PayslipItem[]; adjustments: PayslipItem[] };
}

/** A one-off addition or deduction on a draft run, of a payroll item type. */
export interface PayrollAdjustment {
  id: Uuid;
  employeeId: Uuid;
  type: NameRef & { kind: 'ADDITION' | 'DEDUCTION' };
  amount: Piastres;
  note: string | null;
}
export interface PayrollAdjustmentInput {
  employeeId: Uuid;
  typeId: Uuid;
  amount: Piastres;
  note?: string | null;
}

/** An employee left out of the run, and why. */
export interface SkippedEmployee {
  id: Uuid;
  code: string;
  fullName: string;
  reason: 'NO_SALARY';
}

export interface PayrollRun {
  id: Uuid;
  month: Month;
  status: PayrollStatus;
  calculatedAt: string;
  approvedAt: string | null;
  returnedAt: string | null;
  returnReason: string | null;
  paidAt: string | null;
  totals: PayrollTotals;
  lines: PayrollLine[];
  adjustments: PayrollAdjustment[];
  skipped: SkippedEmployee[];
  /** The rules the run was calculated with: the default, and each level's own. */
  rules: { pay: PayRules; tax: TaxRules; levels?: (NameRef & { pay: PayRules })[] };
}

/** A month in the year's overview: its run's status, or NONE. */
export interface PayrollMonth {
  month: Month;
  status: PayrollStatus | 'NONE';
  totals: PayrollTotals | null;
}

// ── Accounting ──────────────────────────────────────────────────────────────

/** One approved month as accounting sees it. */
export interface AccountingPayrollMonth {
  month: Month;
  status: Exclude<PayrollStatus, 'DRAFT'>;
  approvedAt: string;
  paidAt: string | null;
  totals: PayrollTotals;
  lines: Pick<
    PayrollLine,
    | 'employee'
    | 'gross'
    | 'insuranceStatus'
    | 'insuranceNumber'
    | 'insuredWage'
    | 'employeeInsurance'
    | 'employerInsurance'
    | 'taxable'
    | 'incomeTax'
    | 'martyrFund'
    | 'otherDeductions'
    | 'net'
  >[];
}

export type { PayRules, TaxRules };
