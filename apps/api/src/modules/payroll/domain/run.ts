import {
  attendanceWithin,
  calculateLine,
  daysPay,
  incentiveAmount,
  levelIncentive,
  levelPayRules,
  penaltyPayDays,
  perfectHalves,
  incentiveShare,
  insuredIn,
  workingDays,
  type AttendanceFigures,
  type EmployeePay,
  type Incentive,
  type IncentiveType,
  type LineAmounts,
  type RuleBook,
  type PayrollLine,
  type PayrollTotals,
  type PayslipItem,
  type Penalty,
  type SkippedEmployee,
  type TaxRules,
} from '@cottonil/shared';

/** An employee as payroll reads them from HR: who they are and their pay and insurance. */
export interface RosterEmployee extends EmployeePay {
  id: string;
  code: string;
  fullName: string;
  /** `YYYY-MM-DD`. */
  startDate: string;
  /** Their last working day, `YYYY-MM-DD`; null while they stay. */
  endDate: string | null;
  /** The level whose rules apply; null → the company default. */
  levelId: string | null;
  jobTitle: string;
  department: { id: string; nameEn: string; nameAr: string };
}

/** A one-off line on the run, with its type's names. */
export interface RunAdjustment {
  employeeId: string;
  kind: 'ADDITION' | 'DEDUCTION';
  amount: number;
  nameEn: string;
  nameAr: string;
}

/** Everything one month's run is calculated from. */
export interface RunSources {
  /** `YYYY-MM`. */
  month: string;
  roster: readonly RosterEmployee[];
  attendance: ReadonlyMap<string, AttendanceFigures>;
  /** The month's approved and pending penalties. */
  penalties: readonly Penalty[];
  /** The month's approved and pending incentives. */
  incentives: readonly Incentive[];
  /** Shown rules payroll grants by itself (perfect attendance). */
  automatic: readonly IncentiveType[];
  adjustments: readonly RunAdjustment[];
  /** The company's default attendance rules and every level's own. */
  book: RuleBook;
  tax: TaxRules;
}

/** A line before it is stored: `PayrollLine` without its id. */
export type LineDraft = Omit<PayrollLine, 'id'>;

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/**
 * The month's lines: one per employee with a basic salary (the rest are `skipped`), each from
 * HR's attendance, approved penalties and incentives, the automatic incentives the attendance
 * earns, and the run's one-off lines — with tax and insurance by accounting's rules.
 */
export function buildRun(src: RunSources): { lines: LineDraft[]; skipped: SkippedEmployee[] } {
  const penalties = groupBy(src.penalties, (p) => p.employee.id);
  const incentives = groupBy(src.incentives, (i) => i.employee.id);
  const adjustments = groupBy(src.adjustments, (a) => a.employeeId);
  const lines: LineDraft[] = [];
  const skipped: SkippedEmployee[] = [];

  for (const e of src.roster) {
    if (e.basicSalary === null) {
      skipped.push({ id: e.id, code: e.code, fullName: e.fullName, reason: 'NO_SALARY' });
      continue;
    }
    // The employee's level's own rules and incentive values, else the company's.
    const pay = levelPayRules(src.book, e.levelId);
    const level = e.levelId ? (src.book.levels[e.levelId]?.ref ?? null) : null;
    const own = { p: penalties.get(e.id) ?? [], i: incentives.get(e.id) ?? [] };
    const approvedPenalties = own.p.filter((p) => p.status === 'APPROVED');
    const approvedIncentives = own.i.filter((i) => i.status === 'APPROVED');
    // Perfect attendance is judged per half month (1st–15th, 16th–end); each perfect half earns
    // half the incentive (owner, 2026-12-30).
    const firstDay = e.startDate.startsWith(src.month) ? Number(e.startDate.slice(8, 10)) : 1;
    const monthEnd = Number(lastDayOf(src.month).slice(8, 10));
    const lastDay = e.endDate?.startsWith(src.month) ? Number(e.endDate.slice(8, 10)) : monthEnd;
    const daysEmployed = workingDays(src.month, firstDay, lastDay, pay.shift.weekdays);
    // Days outside the employment are unpaid already: the sheet may still list them when it was
    // built before HR recorded the last working day.
    const sheet = src.attendance.get(e.id) ?? null;
    const partMonth = firstDay > 1 || lastDay < monthEnd;
    const attendance =
      sheet && partMonth ? attendanceWithin(sheet, firstDay, lastDay, daysEmployed) : sheet;
    const halves = perfectHalves(attendance, pay, firstDay, lastDay);
    const earned = src.automatic.flatMap((t) =>
      halves.flatMap((perfect, half) =>
        perfect
          ? [
              {
                ...t,
                value: levelIncentive(src.book, e.levelId, t.id, t.value),
                share: 0.5 as const,
                half,
              },
            ]
          : [],
      ),
    );
    const pending = [...own.p, ...own.i].filter((r) => r.status === 'PENDING').length;
    const adj = adjustments.get(e.id) ?? [];

    const amounts = calculateLine(
      {
        basicSalary: e.basicSalary,
        allowances: e.allowances,
        attendance,
        penalties: approvedPenalties.map((p) => ({ days: penaltyPayDays(p.action, p.days) })),
        incentives: [
          ...approvedIncentives.map(({ basis, value }) => ({ basis, value })),
          ...earned.map(({ basis, value, share }) => ({ basis, value, share })),
        ],
        adjustments: adj,
        // None before the insurance period begins; the month it begins in is taken whole.
        insuredWage: insuredIn(e, src.month) ? e.insuredWage : null,
        pendingRecords: pending,
        // Started inside the month: the working days before the start date are not paid.
        daysBeforeStart: workingDays(src.month, 1, firstDay - 1, pay.shift.weekdays),
        // Left inside it: nor are the working days after the last one worked.
        daysAfterEnd: workingDays(src.month, lastDay + 1, monthEnd, pay.shift.weekdays),
        daysEmployed,
      },
      pay,
      src.tax,
    );
    // Each penalty's and incentive's share, on basic salary ÷ divisor like the line itself.
    const basic = e.basicSalary;
    const worth = (i: { basis: IncentiveType['basis']; value: number }) =>
      incentiveAmount(i.basis, i.value, basic, pay.dayDivisor);

    const details = {
      penalties: approvedPenalties.map((p): PayslipItem => ({
        nameEn: p.violation.nameEn,
        nameAr: p.violation.nameAr,
        date: p.date,
        days: p.days,
        amount: daysPay(penaltyPayDays(p.action, p.days), basic, pay.dayDivisor),
      })),
      incentives: [
        ...approvedIncentives.map((i): PayslipItem => ({
          nameEn: i.type.nameEn,
          nameAr: i.type.nameAr,
          date: i.date,
          amount: worth(i),
        })),
        ...earned.map((t): PayslipItem => ({
          nameEn: `${t.nameEn} (${t.half === 0 ? '1st–15th' : '16th–end'})`,
          nameAr: `${t.nameAr} (${t.half === 0 ? 'من 1 إلى 15' : 'من 16 حتى آخر الشهر'})`,
          amount: incentiveShare(worth(t), t.share),
        })),
      ],
      adjustments: adj.map((a): PayslipItem => ({
        kind: a.kind,
        nameEn: a.nameEn,
        nameAr: a.nameAr,
        amount: a.amount,
      })),
    };

    lines.push({
      employee: {
        id: e.id,
        code: e.code,
        fullName: e.fullName,
        department: e.department,
        jobTitle: e.jobTitle,
        level,
      },
      basicSalary: e.basicSalary,
      allowances: e.allowances,
      insuranceStatus: e.insuranceStatus,
      insuranceNumber: e.insuranceStatus === 'INSURED' ? e.insuranceNumber : null,
      ...amounts,
      details,
    });
  }
  return { lines, skipped };
}

/** The run's totals: sums of its lines; `flagged` counts lines with any flag. */
export function runTotals(lines: readonly LineAmounts[]): PayrollTotals {
  const sum = (pick: (l: LineAmounts) => number) => lines.reduce((s, l) => s + pick(l), 0);
  return {
    employees: lines.length,
    monthSalary: sum((l) => l.monthSalary),
    deductions: sum(
      (l) =>
        l.beforeStartAmount +
        l.afterEndAmount +
        l.absenceAmount +
        l.unpaidLeaveAmount +
        l.latenessAmount +
        l.earlyLeaveAmount +
        l.penaltyAmount,
    ),
    overtime: sum((l) => l.overtimeAmount),
    incentives: sum((l) => l.incentiveAmount),
    additions: sum((l) => l.additions),
    gross: sum((l) => l.gross),
    employeeInsurance: sum((l) => l.employeeInsurance),
    employerInsurance: sum((l) => l.employerInsurance),
    incomeTax: sum((l) => l.incomeTax),
    martyrFund: sum((l) => l.martyrFund),
    otherDeductions: sum((l) => l.otherDeductions),
    net: sum((l) => l.net),
    flagged: lines.filter((l) => l.flags.length > 0).length,
  };
}

/** The last day of a month, `YYYY-MM-DD`. */
export function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
