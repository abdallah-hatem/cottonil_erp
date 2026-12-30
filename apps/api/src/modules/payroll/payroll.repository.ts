import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  LineAmounts,
  PayRules,
  PayrollAdjustment,
  PayrollLine,
  PayrollRun,
  PayrollStatus,
  PayrollTotals,
  SkippedEmployee,
  TaxRules,
} from '@cottonil/shared';
import { audit, type TenantActor } from '../../core/audit';
import { DatabaseService } from '../../database/database.service';
import type { LineDraft } from './domain/run';

type Tx = Prisma.TransactionClient;
/** Serialises the writes to one company's run of a month. */
const runKey = (tenantId: string, month: string) => `run:${tenantId}:${month}`;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

const lineSelect = {
  id: true,
  employeeId: true,
  code: true,
  fullName: true,
  departmentId: true,
  departmentNameEn: true,
  departmentNameAr: true,
  jobTitle: true,
  levelId: true,
  levelNameEn: true,
  levelNameAr: true,
  basicSalary: true,
  allowances: true,
  insuranceStatus: true,
  insuranceNumber: true,
  amounts: true,
  details: true,
} as const;
type LineRow = Prisma.PayrollLineGetPayload<{ select: typeof lineSelect }>;

const toLine = (row: LineRow): PayrollLine => ({
  id: row.id,
  employee: {
    id: row.employeeId,
    code: row.code,
    fullName: row.fullName,
    department: {
      id: row.departmentId,
      nameEn: row.departmentNameEn,
      nameAr: row.departmentNameAr,
    },
    jobTitle: row.jobTitle,
    level:
      row.levelId && row.levelNameEn && row.levelNameAr
        ? { id: row.levelId, nameEn: row.levelNameEn, nameAr: row.levelNameAr }
        : null,
  },
  basicSalary: Number(row.basicSalary),
  allowances: Number(row.allowances),
  insuranceStatus: row.insuranceStatus,
  insuranceNumber: row.insuranceNumber,
  // Lines stored before the start-date and last-day proration existed had none.
  ...({
    daysBeforeStart: 0,
    beforeStartAmount: 0,
    daysAfterEnd: 0,
    afterEndAmount: 0,
    ...(row.amounts as object),
  } as LineAmounts),
  details: row.details as unknown as PayrollLine['details'],
});

export interface RunHeader {
  id: string;
  month: string;
  status: PayrollStatus;
  calculatedAt: string;
  approvedAt: string | null;
  returnedAt: string | null;
  returnReason: string | null;
  paidAt: string | null;
  totals: PayrollTotals;
  skipped: SkippedEmployee[];
  rules: PayrollRun['rules'];
}

const headerSelect = {
  id: true,
  month: true,
  status: true,
  calculatedAt: true,
  approvedAt: true,
  returnedAt: true,
  returnReason: true,
  paidAt: true,
  totals: true,
  skipped: true,
  payRules: true,
  levelRules: true,
  taxRules: true,
} as const;
type HeaderRow = Prisma.PayrollRunGetPayload<{ select: typeof headerSelect }>;

const stamp = (d: Date | null) => d && d.toISOString();
const toHeader = (row: HeaderRow): RunHeader => ({
  id: row.id,
  month: row.month,
  status: row.status,
  calculatedAt: row.calculatedAt.toISOString(),
  approvedAt: stamp(row.approvedAt),
  returnedAt: stamp(row.returnedAt),
  returnReason: row.returnReason,
  paidAt: stamp(row.paidAt),
  totals: row.totals as unknown as PayrollTotals,
  skipped: row.skipped as unknown as SkippedEmployee[],
  rules: {
    pay: row.payRules as unknown as PayRules,
    tax: row.taxRules as unknown as TaxRules,
    levels: (row.levelRules as unknown as PayrollRun['rules']['levels']) ?? [],
  },
});

/** What a run is stored with. */
export interface Calculation {
  lines: LineDraft[];
  skipped: SkippedEmployee[];
  totals: PayrollTotals;
  rules: PayrollRun['rules'];
}

/** Payroll's runs, lines and one-off adjustments. */
@Injectable()
export class PayrollRepository {
  constructor(private readonly db: DatabaseService) {}

  async header(
    tenantId: string,
    month: string,
    client: Tx | DatabaseService = this.db,
  ): Promise<RunHeader | null> {
    const row = await client.payrollRun.findUnique({
      where: { tenantId_month: { tenantId, month } },
      select: headerSelect,
    });
    return row && toHeader(row);
  }

  async run(tenantId: string, month: string): Promise<PayrollRun | null> {
    const row = await this.db.payrollRun.findUnique({
      where: { tenantId_month: { tenantId, month } },
      select: {
        ...headerSelect,
        lines: { select: lineSelect, orderBy: { code: 'asc' } },
        adjustments: {
          select: {
            id: true,
            employeeId: true,
            amount: true,
            note: true,
            type: { select: { id: true, nameEn: true, nameAr: true, kind: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!row) return null;
    const lines = row.lines.map(toLine).sort((a, b) => codeOrder(a.employee.code, b.employee.code));
    const adjustments: PayrollAdjustment[] = row.adjustments.map((a) => ({
      ...a,
      amount: Number(a.amount),
    }));
    return { ...toHeader(row), lines, adjustments };
  }

  async line(tenantId: string, month: string, employeeId: string): Promise<PayrollLine | null> {
    const row = await this.db.payrollLine.findFirst({
      where: { tenantId, employeeId, run: { month } },
      select: lineSelect,
    });
    return row && toLine(row);
  }

  /** The company's runs of a year, or in these statuses, newest first. */
  async headers(
    tenantId: string,
    filter: { year?: number; statuses?: PayrollStatus[] },
  ): Promise<RunHeader[]> {
    const rows = await this.db.payrollRun.findMany({
      where: {
        ...(filter.year !== undefined && { month: { startsWith: `${filter.year}-` } }),
        ...(filter.statuses && { status: { in: filter.statuses } }),
        tenantId,
      },
      select: headerSelect,
      orderBy: { month: 'desc' },
    });
    return rows.map(toHeader);
  }

  /** The run's one-off lines with their types' ids (for a recalculation). */
  async adjustments(tenantId: string, month: string) {
    const rows = await this.db.payrollAdjustment.findMany({
      where: { tenantId, run: { month } },
      select: { employeeId: true, typeId: true, amount: true },
    });
    return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
  }

  /** Holds the company's run of `month` until the transaction ends: its writes go one at a time. */
  private async holdRun(tx: Tx, tenantId: string, month: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${runKey(tenantId, month)},0))`;
  }

  /** Stores a calculation as a DRAFT: creates the run or replaces a draft's lines. */
  async saveCalculation(actor: TenantActor, month: string, calc: Calculation): Promise<void> {
    await this.db.$transaction(
      async (tx) => {
        await this.holdRun(tx, actor.tenantId, month);
        await this.store(tx, actor, month, calc, false);
      },
      { timeout: 60_000 },
    );
  }

  /**
   * Approves a draft in one transaction: holds the run, locks HR's month (`lock`), works the month
   * out (`calculate`) and stores it as APPROVED. The lock and the status commit together or not at
   * all, so a refused or overlapping approval never touches another one's lock. `calculate` reads
   * what is committed, on other connections: HR's writes to the month wait for `lock`, and the
   * run's own (a calculation, a one-off line) for the held run. 404 for no run; 409
   * `RUN_NOT_DRAFT` once approved.
   */
  async approve(
    actor: TenantActor,
    month: string,
    lock: (tx: Tx) => Promise<void>,
    calculate: () => Promise<Calculation>,
  ): Promise<void> {
    const { tenantId } = actor;
    await this.db.$transaction(
      async (tx) => {
        await this.holdRun(tx, tenantId, month);
        const run = await this.header(tenantId, month, tx);
        if (!run) throw new HttpException('NOT_FOUND', 404);
        if (run.status !== 'DRAFT') throw new HttpException('RUN_NOT_DRAFT', 409);
        await lock(tx);
        await this.store(tx, actor, month, await calculate(), true);
      },
      { timeout: 60_000 },
    );
  }

  /**
   * Writes a calculation to the held run, as a DRAFT or (`approve`) APPROVED. 409 `RUN_NOT_DRAFT`
   * unless the run is new or a draft.
   */
  private async store(
    tx: Tx,
    actor: TenantActor,
    month: string,
    calc: Calculation,
    approve: boolean,
  ): Promise<void> {
    const { tenantId } = actor;
    const existing = await tx.payrollRun.findUnique({
      where: { tenantId_month: { tenantId, month } },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== 'DRAFT') throw new HttpException('RUN_NOT_DRAFT', 409);
    const now = new Date();
    const fields = {
      calculatedAt: now,
      calculatedBy: actor.userId,
      payRules: json(calc.rules.pay),
      levelRules: json(calc.rules.levels ?? []),
      taxRules: json(calc.rules.tax),
      skipped: json(calc.skipped),
      totals: json(calc.totals),
      ...(approve && { status: 'APPROVED' as const, approvedAt: now }),
    };
    const run = existing
      ? await tx.payrollRun.update({
          where: { id: existing.id, tenantId },
          data: { ...fields, tenantId },
          select: { id: true },
        })
      : await tx.payrollRun.create({
          data: { ...fields, month, tenantId },
          select: { id: true },
        });
    await tx.payrollLine.deleteMany({ where: { tenantId, runId: run.id } });
    await tx.payrollLine.createMany({
      data: calc.lines.map((l) => {
        const {
          employee,
          basicSalary,
          allowances,
          insuranceStatus,
          insuranceNumber,
          details,
          ...amounts
        } = l;
        return {
          tenantId,
          runId: run.id,
          employeeId: employee.id,
          code: employee.code,
          fullName: employee.fullName,
          departmentId: employee.department.id,
          departmentNameEn: employee.department.nameEn,
          departmentNameAr: employee.department.nameAr,
          jobTitle: employee.jobTitle,
          levelId: employee.level?.id ?? null,
          levelNameEn: employee.level?.nameEn ?? null,
          levelNameAr: employee.level?.nameAr ?? null,
          basicSalary: BigInt(basicSalary),
          allowances: BigInt(allowances),
          insuranceStatus,
          insuranceNumber,
          gross: BigInt(amounts.gross),
          employeeInsurance: BigInt(amounts.employeeInsurance),
          employerInsurance: BigInt(amounts.employerInsurance),
          incomeTax: BigInt(amounts.incomeTax),
          martyrFund: BigInt(amounts.martyrFund),
          otherDeductions: BigInt(amounts.otherDeductions),
          net: BigInt(amounts.net),
          amounts: json(amounts),
          details: json(details),
        };
      }),
    });
    await audit(tx, actor, approve ? 'payroll.run.approved' : 'payroll.run.calculated', run.id);
  }

  /**
   * Moves a run from `from` to the status `data` sets, with `alsoInTx` (the month lock) in the same transaction. 404 for no run; 409 `RUN_STATUS` when it is not `from`.
   */
  async transition(
    actor: TenantActor,
    month: string,
    from: PayrollStatus,
    data: Prisma.PayrollRunUpdateManyMutationInput,
    action: string,
    alsoInTx?: (tx: Tx, run: RunHeader) => Promise<void>,
  ): Promise<void> {
    const { tenantId } = actor;
    await this.db.$transaction(async (tx) => {
      await this.holdRun(tx, tenantId, month);
      const run = await this.header(tenantId, month, tx);
      if (!run) throw new HttpException('NOT_FOUND', 404);
      if (run.status !== from) throw new HttpException('RUN_STATUS', 409);
      await tx.payrollRun.update({ where: { id: run.id, tenantId }, data: { ...data, tenantId } });
      if (alsoInTx) await alsoInTx(tx, run);
      await audit(tx, actor, action, run.id);
    });
  }

  async addAdjustment(
    actor: TenantActor,
    month: string,
    input: { employeeId: string; typeId: string; amount: number; note: string | null },
  ): Promise<string> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      await this.holdRun(tx, tenantId, month);
      const run = await tx.payrollRun.findUnique({
        where: { tenantId_month: { tenantId, month } },
        select: { id: true, status: true },
      });
      if (!run) throw new HttpException('NOT_FOUND', 404);
      if (run.status !== 'DRAFT') throw new HttpException('RUN_NOT_DRAFT', 409);
      const onRun = await tx.payrollLine.count({
        where: { tenantId, runId: run.id, employeeId: input.employeeId },
      });
      if (!onRun) throw new HttpException('EMPLOYEE_NOT_ON_RUN', 400);
      const { id } = await tx.payrollAdjustment.create({
        data: {
          ...input,
          amount: BigInt(input.amount),
          runId: run.id,
          createdBy: actor.userId,
          tenantId,
        },
        select: { id: true },
      });
      await audit(tx, actor, 'payroll.adjustment.created', id);
      return id;
    });
  }

  async removeAdjustment(actor: TenantActor, month: string, id: string): Promise<void> {
    const { tenantId } = actor;
    await this.db.$transaction(async (tx) => {
      await this.holdRun(tx, tenantId, month);
      const found = await tx.payrollAdjustment.findUnique({
        where: { id, tenantId },
        select: { run: { select: { month: true, status: true } } },
      });
      if (!found || found.run.month !== month) throw new HttpException('NOT_FOUND', 404);
      if (found.run.status !== 'DRAFT') throw new HttpException('RUN_NOT_DRAFT', 409);
      await tx.payrollAdjustment.delete({ where: { id, tenantId } });
      await audit(tx, actor, 'payroll.adjustment.deleted', id);
    });
  }
}

/** EMP-2 before EMP-10. */
function codeOrder(a: string, b: string): number {
  const n = (code: string) => Number(/(\d+)$/.exec(code)?.[1] ?? 0);
  return n(a) - n(b) || a.localeCompare(b);
}
