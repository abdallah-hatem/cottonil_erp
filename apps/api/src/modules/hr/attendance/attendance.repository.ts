import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  presentDays,
  withDatedCounts,
  totalLateMinutes,
  type LateEntry,
  type OvertimeEntry,
  type AttendanceFigures,
  type AttendanceRow,
  type EmployeeSearch,
  type IsoDate,
  type Month,
  type Paginated,
} from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { cairoDay, searchWhere, textSearch } from '../employees/employee-search';
import { listItemRef } from '../lists/list-names.pure';
import { MonthLockRepository } from '../month-lock/month-lock.repository';
import { employedIn, monthOf } from '../month-lock/records.pure';

const figures = {
  workDays: true,
  absentDates: true,
  paidLeaveDates: true,
  unpaidLeaveDates: true,
  lateEntries: true,
  earlyEntries: true,
  noPunchDays: true,
  missingPunchDays: true,
  overtimeEntries: true,
  fromPunches: true,
  updatedAt: true,
} as const;

type FigureRow = {
  workDays: number;
  absentDates: number[];
  paidLeaveDates: number[];
  unpaidLeaveDates: number[];
  lateEntries: Prisma.JsonValue;
  earlyEntries: Prisma.JsonValue;
  noPunchDays: number[];
  missingPunchDays: number[];
  overtimeEntries: Prisma.JsonValue;
  fromPunches: boolean;
  updatedAt: Date;
};

export function figuresFromRow(
  row: FigureRow,
): AttendanceFigures & { updatedAt: string; fromPunches: boolean } {
  return {
    ...withDatedCounts({
      workDays: row.workDays,
      absentDates: row.absentDates ?? [],
      paidLeaveDates: row.paidLeaveDates ?? [],
      unpaidLeaveDates: row.unpaidLeaveDates ?? [],
      lateEntries: (row.lateEntries as unknown as LateEntry[]) ?? [],
      earlyEntries: (row.earlyEntries as unknown as LateEntry[]) ?? [],
      noPunchDays: row.noPunchDays ?? [],
      missingPunchDays: row.missingPunchDays ?? [],
      overtimeEntries: (row.overtimeEntries as unknown as OvertimeEntry[]) ?? [],
    }),
    fromPunches: row.fromPunches,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** HR's monthly attendance sheet (`AttendanceMonth`). */
@Injectable()
export class AttendanceRepository {
  constructor(
    private readonly db: DatabaseService,
    private readonly locks: MonthLockRepository,
  ) {}

  /** One page of the employees who work in the month, with their record of the month. */
  async page(
    tenantId: string,
    query: {
      month: Month;
      page: number;
      limit: number;
      q?: string;
    },
  ): Promise<Paginated<AttendanceRow>> {
    const { month, page, limit } = query;
    const where: Prisma.EmployeeWhereInput = {
      ...employedIn(month),
      ...(textSearch(query.q) ?? {}),
      tenantId,
    };
    const [total, rows, locked] = await Promise.all([
      this.db.employee.count({ where }),
      this.db.employee.findMany({
        where,
        select: {
          id: true,
          code: true,
          fullName: true,
          fingerprintId: true,
          department: listItemRef,
          attendance: { where: { tenantId, month }, select: figures },
        },
        orderBy: [{ codeNumber: 'asc' }, { code: 'asc' }],
        take: limit,
        skip: (page - 1) * limit,
      }),
      this.locks.lockedMonths(tenantId, [month]),
    ]);
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map(({ attendance, fingerprintId, ...employee }) => {
        const record = attendance[0] && figuresFromRow(attendance[0]);
        return {
          employee,
          month,
          fingerprintId,
          record: record ? { ...record, presentDays: presentDays(record) } : null,
          locked: locked.has(month),
        };
      }),
    };
  }

  /** Everyone employed on the day whom the search finds, by code, with the leave HR dated in its month. */
  async onDay(tenantId: string, date: IsoDate, search: EmployeeSearch) {
    const day = new Date(date + 'T00:00:00Z');
    const rows = await this.db.employee.findMany({
      where: {
        startDate: { lte: day },
        // Under AND, so each one's own OR is kept.
        AND: [
          { OR: [{ endDate: null }, { endDate: { gte: day } }] },
          searchWhere(search, cairoDay()),
        ],
        tenantId,
      },
      select: {
        id: true,
        code: true,
        fullName: true,
        fingerprintId: true,
        levelId: true,
        department: listItemRef,
        attendance: {
          where: { tenantId, month: monthOf(date) },
          select: { paidLeaveDates: true, unpaidLeaveDates: true },
        },
      },
      orderBy: [{ codeNumber: 'asc' }, { code: 'asc' }],
    });
    return rows.map(({ attendance, ...row }) => ({
      ...row,
      paidLeaveDates: attendance[0]?.paidLeaveDates ?? [],
      unpaidLeaveDates: attendance[0]?.unpaidLeaveDates ?? [],
    }));
  }

  /** Creates or replaces one record. 404 for an unknown employee; 409 when the month is locked. */
  async save(actor: TenantActor, employeeId: string, month: Month, input: AttendanceFigures) {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      await this.locks.refuseLocked(tx, tenantId, month);
      const lateEntries = [...input.lateEntries].sort((a, b) => a.day - b.day);
      const data = {
        ...withDatedCounts(input),
        lateEntries: lateEntries as unknown as Prisma.InputJsonValue,
        lateMinutes: totalLateMinutes(lateEntries),
        earlyEntries: [...input.earlyEntries].sort(
          (a, b) => a.day - b.day,
        ) as unknown as Prisma.InputJsonValue,
        earlyMinutes: totalLateMinutes(input.earlyEntries),
        noPunchDays: [...input.noPunchDays].sort((a, b) => a - b),
        missingPunchDays: [...input.missingPunchDays].sort((a, b) => a - b),
        overtimeEntries: [...input.overtimeEntries].sort(
          (a, b) => a.day - b.day,
        ) as unknown as Prisma.InputJsonValue,
        overtimeMinutes: input.overtimeEntries.reduce((sum, e) => sum + e.minutes, 0),
        // Saved by hand: no longer only what the punches said.
        fromPunches: false,
        updatedBy: actor.userId,
      };
      const row = await tx.attendanceMonth.upsert({
        where: { employeeId_month: { employeeId, month }, tenantId },
        create: { ...data, employeeId, month, tenantId },
        update: { ...data, tenantId },
        select: figures,
      });
      const record = figuresFromRow(row);
      return { ...record, presentDays: presentDays(record) };
    });
  }

  /** Records a full month (no absence, leave, lateness or overtime) for everyone without one. */
  async fill(actor: TenantActor, month: Month, workDays: number): Promise<number> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      await this.locks.refuseLocked(tx, tenantId, month);
      const missing = await tx.employee.findMany({
        where: {
          ...employedIn(month),
          tenantId,
          attendance: { none: { tenantId, month } },
        },
        select: { id: true },
      });
      const { count } = await tx.attendanceMonth.createMany({
        data: missing.map(({ id }) => ({
          tenantId,
          employeeId: id,
          month,
          workDays,
          absentDays: 0,
          paidLeaveDays: 0,
          unpaidLeaveDays: 0,
          lateEntries: [],
          lateMinutes: 0,
          earlyEntries: [],
          earlyMinutes: 0,
          overtimeEntries: [],
          overtimeMinutes: 0,
          updatedBy: actor.userId,
        })),
        skipDuplicates: true,
      });
      return count;
    });
  }

  /** Every record of the month by employee id (payroll). */
  async month(tenantId: string, month: Month): Promise<Map<string, AttendanceFigures>> {
    const rows = await this.db.attendanceMonth.findMany({
      where: { tenantId, month },
      select: { employeeId: true, ...figures },
    });
    return new Map(
      rows.map(({ employeeId, ...row }) => {
        const { updatedAt: _u, fromPunches: _p, ...record } = figuresFromRow(row);
        return [employeeId, record];
      }),
    );
  }

  /**
   * Writes the months built from punches, inside one transaction (409 when the month is locked).
   * Leave HR recorded stays; work days, absences, late days and overtime days are replaced.
   */
  async saveBuilt(
    actor: TenantActor,
    month: Month,
    built: {
      employeeId: string;
      workDays: number;
      absentDates: number[];
      lateEntries: LateEntry[];
      earlyEntries: LateEntry[];
      noPunchDays: number[];
      missingPunchDays: number[];
      overtimeEntries: OvertimeEntry[];
    }[],
  ) {
    const { tenantId } = actor;
    await this.db.$transaction(
      async (tx) => {
        await this.locks.refuseLocked(tx, tenantId, month);
        for (const b of built) {
          const data = {
            workDays: b.workDays,
            absentDates: b.absentDates,
            absentDays: b.absentDates.length,
            lateEntries: b.lateEntries as unknown as Prisma.InputJsonValue,
            lateMinutes: totalLateMinutes(b.lateEntries),
            earlyEntries: b.earlyEntries as unknown as Prisma.InputJsonValue,
            earlyMinutes: totalLateMinutes(b.earlyEntries),
            noPunchDays: b.noPunchDays,
            missingPunchDays: b.missingPunchDays,
            overtimeEntries: b.overtimeEntries as unknown as Prisma.InputJsonValue,
            overtimeMinutes: b.overtimeEntries.reduce((sum, e) => sum + e.minutes, 0),
            fromPunches: true,
            updatedBy: actor.userId,
          };
          await tx.attendanceMonth.upsert({
            where: { employeeId_month: { employeeId: b.employeeId, month }, tenantId },
            create: {
              employeeId: b.employeeId,
              month,
              paidLeaveDays: 0,
              unpaidLeaveDays: 0,
              ...data,
              tenantId,
            },
            update: { ...data, tenantId },
          });
        }
      },
      { timeout: 120_000 },
    );
  }

  /** The days of leave (paid or unpaid) HR already dated in the month, by employee id. */
  async leave(tenantId: string, month: Month): Promise<Map<string, number[]>> {
    const rows = await this.db.attendanceMonth.findMany({
      where: { tenantId, month },
      select: { employeeId: true, paidLeaveDates: true, unpaidLeaveDates: true },
    });
    return new Map(rows.map((r) => [r.employeeId, [...r.paidLeaveDates, ...r.unpaidLeaveDates]]));
  }

  /** Employees who work in the month, with their machine number, level, first and last day. */
  enrolled(tenantId: string, month: Month) {
    return this.db.employee.findMany({
      where: { ...employedIn(month), tenantId },
      select: { id: true, fingerprintId: true, levelId: true, startDate: true, endDate: true },
    });
  }

  employeeExists(tenantId: string, id: string) {
    return this.db.employee.count({ where: { id, tenantId } }).then((n) => n > 0);
  }
}
