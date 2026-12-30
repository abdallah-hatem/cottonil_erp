import { HttpException, Injectable } from '@nestjs/common';
import {
  cairoDay,
  isoDay,
  type AccountingPayrollMonth,
  type Month,
  type PayrollFlag,
  type PayrollMonth,
  type PayrollRun,
} from '@cottonil/shared';
import {
  AttendanceService,
  EmployeesService,
  IncentivesService,
  MonthLockService,
  PayItemTypesService,
  LevelsService,
  PenaltiesService,
} from '../hr';
import { TaxRulesService } from '../accounting';
import type { TenantActor } from '../../core/audit';
import { buildRun, runTotals, type RunAdjustment } from './domain/run';
import { PayrollRepository, type RunHeader } from './payroll.repository';
import type { AdjustmentDto } from './payroll.dto';

/** The current month in Cairo. */
const thisMonth = (): Month => isoDay(cairoDay()).slice(0, 7);

/** Line flags that stop an approval, and the code each is refused with. */
const APPROVAL_BLOCKERS: readonly (readonly [PayrollFlag, string])[] = [
  ['PENDING_RECORDS', 'PENDING_RECORDS'],
  ['NO_ATTENDANCE', 'ATTENDANCE_MISSING'],
  ['MISSING_PUNCH', 'MISSING_PUNCHES'],
];

/**
 * The monthly payroll. A run is calculated from HR (who is employed, their pay and insurance,
 * attendance, penalties and incentives) and accounting (the tax and insurance rules), adjusted
 * with one-off lines while DRAFT, and approved — which locks HR's month and hands it to
 * accounting. Accounting returns it to payroll or marks it paid; no journal entries are made.
 * Reads HR and accounting only through their exported services.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly runs: PayrollRepository,
    private readonly employees: EmployeesService,
    private readonly attendance: AttendanceService,
    private readonly levels: LevelsService,
    private readonly penalties: PenaltiesService,
    private readonly incentives: IncentivesService,
    private readonly locks: MonthLockService,
    private readonly itemTypes: PayItemTypesService,
    private readonly tax: TaxRulesService,
  ) {}

  /** 400 `MONTH_IN_FUTURE` for a month after this one (Cairo). */
  private refuseFuture(month: Month) {
    if (month > thisMonth()) throw new HttpException('MONTH_IN_FUTURE', 400);
  }

  /** Works the month out from today's HR records and rules. */
  private async compute(tenantId: string, month: Month) {
    const [roster, attendance, penalties, incentives, book, tax, saved] = await Promise.all([
      this.employees.roster(tenantId, month),
      this.attendance.forMonth(tenantId, month),
      this.penalties.forMonth(tenantId, month),
      this.incentives.forMonth(tenantId, month),
      this.levels.book(tenantId),
      this.tax.current(tenantId),
      this.runs.adjustments(tenantId, month),
    ]);
    const types = new Map(
      (
        await this.itemTypes.byIds(
          tenantId,
          saved.map((a) => a.typeId),
        )
      ).map((t) => [t.id, t]),
    );
    const adjustments: RunAdjustment[] = saved.flatMap((a) => {
      const type = types.get(a.typeId);
      return type
        ? [
            {
              employeeId: a.employeeId,
              kind: type.kind,
              amount: a.amount,
              nameEn: type.nameEn,
              nameAr: type.nameAr,
            },
          ]
        : [];
    });
    const { lines, skipped } = buildRun({
      month,
      roster,
      attendance,
      penalties,
      incentives: incentives.records,
      automatic: incentives.automatic,
      adjustments,
      book,
      tax,
    });
    // The rules kept with the run: the default and each level's own that a line used.
    const used = new Set(lines.map((l) => l.employee.level?.id).filter(Boolean));
    const levels = Object.values(book.levels)
      .filter((l) => l.pay && used.has(l.ref.id))
      .map((l) => ({ ...l.ref, pay: l.pay! }));
    return { lines, skipped, totals: runTotals(lines), rules: { pay: book.defaults, tax, levels } };
  }

  /** Creates the month's run, or recalculates a draft. 409 `RUN_NOT_DRAFT` once approved. */
  async calculate(actor: TenantActor, month: Month): Promise<PayrollRun> {
    const { tenantId } = actor;
    this.refuseFuture(month);
    const header = await this.runs.header(tenantId, month);
    if (header && header.status !== 'DRAFT') throw new HttpException('RUN_NOT_DRAFT', 409);
    await this.runs.saveCalculation(actor, month, await this.compute(tenantId, month));
    return this.get(tenantId, month);
  }

  async get(tenantId: string, month: Month): Promise<PayrollRun> {
    const run = await this.runs.run(tenantId, month);
    if (!run) throw new HttpException('NOT_FOUND', 404);
    return run;
  }

  /** The year's twelve months with each run's status and totals. */
  async year(tenantId: string, year: number): Promise<PayrollMonth[]> {
    const headers = await this.runs.headers(tenantId, { year });
    const byMonth = new Map(headers.map((h) => [h.month, h]));
    return Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const run = byMonth.get(month);
      return { month, status: run?.status ?? 'NONE', totals: run?.totals ?? null };
    });
  }

  line(tenantId: string, month: Month, employeeId: string) {
    return this.runs.line(tenantId, month, employeeId).then((line) => {
      if (!line) throw new HttpException('NOT_FOUND', 404);
      return line;
    });
  }

  /**
   * Approves a draft: locks HR's month first, so nothing changes under the final calculation,
   * then recalculates and stores it as APPROVED, all in one transaction. Refused, with the month
   * left as it was, with 409:
   * - `MONTH_NOT_OVER` until the month has ended (Cairo);
   * - `RUN_EMPTY` with no line;
   * - `PENDING_RECORDS` while penalties or incentives of the month await a decision;
   * - `ATTENDANCE_MISSING` while someone has no attendance recorded;
   * - `MISSING_PUNCHES` while a day with a single punch is not fixed (the last two: owner,
   *   2026-12-29).
   */
  async approve(actor: TenantActor, month: Month): Promise<PayrollRun> {
    const { tenantId } = actor;
    if (month >= thisMonth()) throw new HttpException('MONTH_NOT_OVER', 409);
    await this.runs.approve(
      actor,
      month,
      (tx) => this.locks.lock(tx, actor, month),
      async () => {
        const calc = await this.compute(tenantId, month);
        if (!calc.lines.length) throw new HttpException('RUN_EMPTY', 409);
        for (const [flag, code] of APPROVAL_BLOCKERS)
          if (calc.lines.some((l) => l.flags.includes(flag))) throw new HttpException(code, 409);
        return calc;
      },
    );
    return this.get(tenantId, month);
  }

  async addAdjustment(actor: TenantActor, month: Month, input: AdjustmentDto): Promise<PayrollRun> {
    await this.itemTypes.requireSelectable(actor.tenantId, input.typeId);
    await this.runs.addAdjustment(actor, month, { ...input, note: input.note ?? null });
    return this.calculate(actor, month);
  }

  async removeAdjustment(actor: TenantActor, month: Month, id: string): Promise<PayrollRun> {
    await this.runs.removeAdjustment(actor, month, id);
    return this.calculate(actor, month);
  }

  // ── Accounting ────────────────────────────────────────────────────────────

  /** Every month payroll approved, newest first. */
  async approvedMonths(tenantId: string): Promise<RunHeader[]> {
    return this.runs.headers(tenantId, { statuses: ['APPROVED', 'PAID'] });
  }

  /** One approved month: totals and each line's insurance and taxes. */
  async accountingMonth(tenantId: string, month: Month): Promise<AccountingPayrollMonth> {
    const run = await this.runs.run(tenantId, month);
    if (!run || run.status === 'DRAFT' || !run.approvedAt)
      throw new HttpException('NOT_FOUND', 404);
    return {
      month,
      status: run.status,
      approvedAt: run.approvedAt,
      paidAt: run.paidAt,
      totals: run.totals,
      lines: run.lines.map((l) => ({
        employee: l.employee,
        gross: l.gross,
        insuranceStatus: l.insuranceStatus,
        insuranceNumber: l.insuranceNumber,
        insuredWage: l.insuredWage,
        employeeInsurance: l.employeeInsurance,
        employerInsurance: l.employerInsurance,
        taxable: l.taxable,
        incomeTax: l.incomeTax,
        martyrFund: l.martyrFund,
        otherDeductions: l.otherDeductions,
        net: l.net,
      })),
    };
  }

  /** Sends an approved month back to payroll (a draft again, HR's month unlocked), with why. */
  async returnToPayroll(actor: TenantActor, month: Month, reason: string) {
    await this.runs.transition(
      actor,
      month,
      'APPROVED',
      { status: 'DRAFT', approvedAt: null, returnedAt: new Date(), returnReason: reason },
      'payroll.run.returned',
      (tx) => this.locks.unlock(tx, actor.tenantId, month),
    );
    return this.accountingMonthOrDraft(actor.tenantId, month);
  }

  /** Marks an approved month's salaries paid: PAID, final. No journal entries (owner, 2026-12-30). */
  async pay(actor: TenantActor, month: Month) {
    await this.runs.transition(
      actor,
      month,
      'APPROVED',
      { status: 'PAID', paidAt: new Date() },
      'payroll.run.paid',
    );
    return this.accountingMonth(actor.tenantId, month);
  }

  private async accountingMonthOrDraft(tenantId: string, month: Month) {
    const header = await this.runs.header(tenantId, month);
    return { month, status: header?.status ?? 'NONE' };
  }
}
