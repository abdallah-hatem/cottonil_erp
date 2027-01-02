import { expiringKinds, isMaleId, missingKinds } from '@cottonil/shared';
import type { EmployeeSearch, EmployeeCard, EmployeeProfile, ExpiringKind } from '@cottonil/shared';
import { ageOn, cairoDay, searchWhere, startState, textSearch, viewWhere } from './employee-search';
import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { audit, auditEdit, firstAuditAt, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { DepartmentsRepository } from '../lists/departments.repository';
import { assertSelectable, listItemRef } from '../lists/list-names.pure';
import type {
  Employee,
  EmployeePay,
  Month,
  Paginated,
  EmployeeSummary,
  PayrollEmployeeOption,
} from '@cottonil/shared';
import { employedIn } from '../month-lock/records.pure';
import type { EmployeePayDto } from './pay.dto';
const summary = {
  id: true,
  fullName: true,
  department: listItemRef,
  jobTitle: true,
  startDate: true,
} as const;
// The payroll lookup shows these four only — never identity or profile fields (§3).
const option = { id: true, code: true, fullName: true, department: listItemRef } as const;
const details = {
  ...summary,
  code: true,
  birthDate: true,
  nationalId: true,
  motherName: true,
  idExpiryDate: true,
} as const;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const paySelect = {
  basicSalary: true,
  allowances: true,
  insuranceStatus: true,
  insuranceNumber: true,
  insuredWage: true,
  insuranceStartDate: true,
  levelId: true,
  fingerprintId: true,
} as const;
type PayRow = {
  basicSalary: bigint | null;
  allowances: bigint;
  insuranceStatus: EmployeePay['insuranceStatus'];
  insuranceNumber: string | null;
  insuredWage: bigint | null;
  insuranceStartDate: Date | null;
  levelId: string | null;
  fingerprintId: string | null;
};
/** Pay and insurance as the API returns them (BigInt piastres → number). */
export const payFromRow = (row: PayRow): EmployeePay => ({
  basicSalary: row.basicSalary === null ? null : Number(row.basicSalary),
  allowances: Number(row.allowances),
  insuranceStatus: row.insuranceStatus,
  insuranceNumber: row.insuranceNumber,
  insuredWage: row.insuredWage === null ? null : Number(row.insuredWage),
  insuranceStartDate: row.insuranceStartDate && iso(row.insuranceStartDate),
  levelId: row.levelId,
  fingerprintId: row.fingerprintId,
});
/** A row's pay and insurance fields, and the rest of it. */
function splitPay<R extends PayRow>(row: R) {
  const {
    basicSalary,
    allowances,
    insuranceStatus,
    insuranceNumber,
    insuredWage,
    insuranceStartDate,
    levelId,
    fingerprintId,
    ...rest
  } = row;
  const pay = payFromRow({
    basicSalary,
    allowances,
    insuranceStatus,
    insuranceNumber,
    insuredWage,
    insuranceStartDate,
    levelId,
    fingerprintId,
  });
  return { pay, rest };
}
/** Who payroll pays for a month: started by its last day, and not gone before its first. */
export interface RosterEmployee extends EmployeePay {
  id: string;
  code: string;
  fullName: string;
  startDate: string;
  /** Their last working day, or null while they stay. */
  endDate: string | null;
  jobTitle: string;
  department: { id: string; name: string };
}
/** The papers whose last day is `until` or earlier. */
const expiringBy = (until: Date, today: Date, dates: Record<ExpiringKind, Date | null>) =>
  expiringKinds.flatMap((kind) => {
    const date = dates[kind];
    return date && date <= until ? [{ kind, expiryDate: iso(date), expired: date < today }] : [];
  });
/** A stored row with its dates as `YYYY-MM-DD`. */
const dated = <R extends { birthDate: Date; startDate: Date; idExpiryDate: Date | null }>(
  row: R,
) => ({
  ...row,
  birthDate: iso(row.birthDate),
  startDate: iso(row.startDate),
  idExpiryDate: row.idExpiryDate && iso(row.idExpiryDate),
});
@Injectable()
export class EmployeesRepository {
  constructor(
    private db: DatabaseService,
    private departments: DepartmentsRepository,
  ) {}
  async create(actor: TenantActor, requestKey: string, input: EmployeeDto): Promise<Employee> {
    const { tenantId, userId: createdBy } = actor;
    const { fullName, nationalId, birthDate, departmentId, jobTitle, startDate, scanIds } = input;
    const fields = {
      fullName,
      nationalId,
      birthDate: new Date(birthDate),
      // Only when given, so a hire without them keeps the fingerprint it had before they existed.
      ...(input.motherName && { motherName: input.motherName }),
      ...(input.idExpiryDate && { idExpiryDate: new Date(input.idExpiryDate) }),
      departmentId,
      jobTitle,
      startDate: new Date(startDate),
    };
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([fields, [...scanIds].sort()]))
      .digest('hex');
    try {
      const row = await this.db.$transaction(async (tx) => {
        // Serialize retries for this actor and key before looking at single-use scan IDs. A super
        // admin's key counts in one company: a retry never answers with another one's employee.
        const lock = tenantId + createdBy + requestKey.toLowerCase();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
        const prior = await tx.employee.findUnique({
          where: { tenantId_createdBy_requestKey: { tenantId, createdBy, requestKey } },
          select: { ...details, fingerprint: true },
        });
        if (prior) {
          const { fingerprint: previous, ...employee } = prior;
          if (previous !== fingerprint) throw new HttpException('KEY_REUSED', 409);
          return employee;
        }
        // After the replay check: a retry of a hire whose department was hidden since still replays.
        await this.departments.requireSelectable(tx, tenantId, departmentId);
        const consumed = await tx.scan.deleteMany({
          where: {
            id: { in: scanIds },
            tenantId,
            userId: createdBy,
            expiresAt: { gt: new Date() },
          },
        });
        if (consumed.count !== scanIds.length) throw new HttpException('NOT_FOUND', 404);
        const employee = await tx.employee.create({
          data: { ...fields, tenantId, createdBy, requestKey, fingerprint },
          select: details,
        });
        await audit(tx, actor, 'hr.employee.created', employee.id);
        return employee;
      });
      return dated(row);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        // Someone who left comes back on their own record, so HR is told to look in Archived.
        const holder = await this.db.employee.findUnique({
          where: { tenantId_nationalId: { tenantId, nationalId } },
          select: { endDate: true },
        });
        throw new HttpException(holder?.endDate ? 'DUPLICATE_ID_ARCHIVED' : 'DUPLICATE_ID', 409);
      }
      throw err;
    }
  }
  async list(
    tenantId: string,
    { q, page, limit, sort, order }: EmployeeQuery,
  ): Promise<Paginated<EmployeeSummary>> {
    const where: Prisma.EmployeeWhereInput = { ...textSearch(q), tenantId };
    const [total, rows] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: summary,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ [sort === 'name' ? 'fullName' : 'startDate']: order }, { id: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map((row) => ({ ...row, startDate: iso(row.startDate) })),
    };
  }

  /** Name or code search (`textSearch`); an empty search lists every employee of the tenant. */
  async lookup(
    tenantId: string,
    { q, page, limit }: { q?: string; page: number; limit: number },
  ): Promise<Paginated<PayrollEmployeeOption>> {
    const where: Prisma.EmployeeWhereInput = { ...textSearch(q), tenantId };
    const [total, data] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: option,
          take: limit,
          skip: (page - 1) * limit,
          // By the code's number: as text, EMP-10000 would come before EMP-1001.
          orderBy: [{ codeNumber: 'asc' }, { code: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data,
    };
  }

  /** `expiringDays`: how far ahead an expiry counts as soon; null, only what has expired. */
  async search(
    tenantId: string,
    input: EmployeeSearch,
    expiringDays: number | null,
  ): Promise<Paginated<EmployeeCard>> {
    const { page, limit } = input;
    const today = cairoDay();
    const until = new Date(today.getTime() + (expiringDays ?? -1) * 86_400_000);
    const where: Prisma.EmployeeWhereInput = {
      AND: [{ tenantId }, viewWhere(input.view, until), searchWhere(input, today)],
    };
    const [total, rows] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: {
            ...summary,
            endDate: true,
            code: true,
            nationalId: true,
            fingerprintId: true,
            idExpiryDate: true,
            militaryExpiryDate: true,
            files: { where: { replacedAt: null }, select: { kind: true } },
          },
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map(
        ({ nationalId, endDate, idExpiryDate, militaryExpiryDate, files, ...row }) => ({
          ...row,
          missing: missingKinds(
            isMaleId(nationalId),
            files.map(({ kind }) => kind),
          ),
          expiring: expiringBy(until, today, {
            idCardBack: idExpiryDate,
            militaryCertificate: militaryExpiryDate,
          }),
          idSuffix: nationalId.slice(-4),
          startDate: iso(row.startDate),
          endDate: endDate && iso(endDate),
          status: startState(row.startDate, today, endDate),
        }),
      ),
    };
  }
  /**
   * Replaces an employee's pay and insurance, audited field by field. 409 `DUPLICATE_INSURANCE_NUMBER`
   * when another employee has the number (the unique index is the last word).
   */
  async updatePay(actor: TenantActor, id: string, input: EmployeePayDto): Promise<EmployeePay> {
    try {
      return await this.db.$transaction(async (tx) => {
        const { tenantId } = actor;
        const before = await tx.employee.findUnique({
          where: { id, tenantId },
          select: paySelect,
        });
        if (!before) throw new HttpException('NOT_FOUND', 404);
        // A new level must be shown; one the employee already has may since have been hidden.
        if (input.levelId && input.levelId !== before.levelId)
          assertSelectable(
            'LEVEL',
            await tx.employeeLevel.findUnique({
              where: { id: input.levelId, tenantId },
              select: { isActive: true },
            }),
          );
        const row = await tx.employee.update({
          where: { id, tenantId },
          data: {
            basicSalary: input.basicSalary === null ? null : BigInt(input.basicSalary),
            allowances: BigInt(input.allowances),
            insuranceStatus: input.insuranceStatus,
            insuranceNumber: input.insuranceNumber,
            insuredWage: input.insuredWage === null ? null : BigInt(input.insuredWage),
            insuranceStartDate: input.insuranceStartDate && new Date(input.insuranceStartDate),
            levelId: input.levelId,
            fingerprintId: input.fingerprintId,
          },
          select: paySelect,
        });
        const [old, pay] = [payFromRow(before), payFromRow(row)];
        const audited = ({
          basicSalary,
          allowances,
          insuranceStatus,
          insuredWage,
        }: EmployeePay) => ({
          basicSalary,
          allowances,
          insuranceStatus,
          insuredWage,
        });
        await auditEdit(tx, actor, 'hr.employee.pay_updated', id, audited(old), audited(pay));
        return pay;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new HttpException(
          JSON.stringify(err.meta?.target ?? '').includes('fingerprint')
            ? 'DUPLICATE_FINGERPRINT_ID'
            : 'DUPLICATE_INSURANCE_NUMBER',
          409,
        );
      throw err;
    }
  }

  /**
   * Sets or clears an employee's last working day, audited. 400 `END_BEFORE_START` for a day before
   * the start date (a CHECK in the database too).
   */
  async setEndDate(actor: TenantActor, id: string, endDate: string | null) {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      const before = await tx.employee.findUnique({
        where: { id, tenantId },
        select: { startDate: true, endDate: true },
      });
      if (!before) throw new HttpException('NOT_FOUND', 404);
      const end = endDate === null ? null : new Date(endDate);
      if (end && end < before.startDate) throw new HttpException('END_BEFORE_START', 400);
      await tx.employee.update({
        where: { id, tenantId },
        data: { endDate: end },
        select: { id: true },
      });
      const old = before.endDate && iso(before.endDate);
      await auditEdit(tx, actor, 'hr.employee.end_date_updated', id, { endDate: old }, { endDate });
      return { endDate, status: startState(before.startDate, cairoDay(), end) };
    });
  }

  /** Everyone who works in `month`, with pay and insurance, ordered by code. */
  async roster(tenantId: string, month: Month): Promise<RosterEmployee[]> {
    const rows = await this.db.employee.findMany({
      where: { ...employedIn(month), tenantId },
      select: { ...option, jobTitle: true, startDate: true, endDate: true, ...paySelect },
      orderBy: [{ codeNumber: 'asc' }, { code: 'asc' }],
    });
    return rows.map((row) => {
      const { pay, rest } = splitPay(row);
      return {
        ...rest,
        startDate: iso(rest.startDate),
        endDate: rest.endDate && iso(rest.endDate),
        ...pay,
      };
    });
  }

  /** Employees by id with code and name (for HR's record lists). */
  async names(tenantId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    return this.db.employee.findMany({
      where: { tenantId, id: { in: [...new Set(ids)] } },
      select: { id: true, code: true, fullName: true },
    });
  }

  async profile(tenantId: string, id: string): Promise<EmployeeProfile> {
    const [found, createdAt] = await Promise.all([
      this.db.employee.findUnique({
        where: { id, tenantId },
        select: {
          ...details,
          endDate: true,
          ...paySelect,
          level: listItemRef,
          creator: { select: { displayName: true } },
        },
      }),
      firstAuditAt(this.db, tenantId, 'hr.employee.created', id),
    ]);
    if (!found) throw new HttpException('NOT_FOUND', 404);
    const { creator, level, ...withPay } = found;
    const { pay, rest: row } = splitPay(withPay);
    const today = cairoDay();
    return {
      ...dated(row),
      endDate: row.endDate && iso(row.endDate),
      pay,
      level,
      createdBy: creator.displayName,
      createdAt: createdAt?.toISOString() ?? null,
      age: ageOn(row.birthDate, today),
      status: startState(row.startDate, today, row.endDate),
    };
  }
}
