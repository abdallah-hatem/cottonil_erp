import { HttpException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  levelPayRules,
  levelScale,
  repetitionWindowStart,
  resolveLevel,
  type Month,
  type Paginated,
  type Penalty,
  type RecordStatus,
  type RuleBook,
  type ViolationLevel,
} from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { assertSelectable } from '../lists/list-names.pure';
import { MonthLockRepository } from '../month-lock/month-lock.repository';
import { decimal, iso, monthOf, monthRange, refuseDecided } from '../month-lock/records.pure';
import { VIOLATION } from './violations.repository';

const select = {
  id: true,
  employee: { select: { id: true, code: true, fullName: true } },
  violation: { select: { id: true, nameEn: true, nameAr: true } },
  date: true,
  status: true,
  level: true,
  action: true,
  days: true,
  note: true,
  cancelReason: true,
  createdAt: true,
} as const;

type Row = Prisma.PenaltyRecordGetPayload<{ select: typeof select }>;

const toPenalty = (row: Row): Penalty => ({
  ...row,
  date: iso(row.date),
  days: decimal(row.days),
  createdAt: row.createdAt.toISOString(),
});

/** Penalties HR records. Pending until approved or cancelled; never deleted. */
@Injectable()
export class PenaltiesRepository {
  constructor(
    private readonly db: DatabaseService,
    private readonly locks: MonthLockRepository,
  ) {}

  async page(
    tenantId: string,
    query: {
      month: Month;
      status?: RecordStatus;
      employeeId?: string;
      page: number;
      limit: number;
    },
  ): Promise<Paginated<Penalty>> {
    const where: Prisma.PenaltyRecordWhereInput = {
      date: monthRange(query.month),
      ...(query.status && { status: query.status }),
      ...(query.employeeId && { employeeId: query.employeeId }),
      tenantId,
    };
    const { page, limit } = query;
    const [total, rows] = await this.db.$transaction([
      this.db.penaltyRecord.count({ where }),
      this.db.penaltyRecord.findMany({
        where,
        select,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: limit,
        skip: (page - 1) * limit,
      }),
    ]);
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map(toPenalty),
    };
  }

  /**
   * The level a penalty for `violationId` dated `date` takes now: 1 + the approved penalties of the
   * same employee and violation dated in the repetition window up to `date` (`exceptId` left out).
   * The window and the scale are the employee's level's own, else the company's (`book`).
   */
  async level(
    client: Prisma.TransactionClient | DatabaseService,
    tenantId: string,
    input: { employeeId: string; violationId: string; date: string; exceptId?: string },
    book: RuleBook,
    fallback: ViolationLevel[],
  ): Promise<ViolationLevel> {
    const employee = await client.employee.findUnique({
      where: { id: input.employeeId, tenantId },
      select: { levelId: true },
    });
    if (!employee) throw new HttpException('NOT_FOUND', 404);
    const window = levelPayRules(book, employee.levelId).repetitionWindow;
    const prior = await client.penaltyRecord.count({
      where: {
        employeeId: input.employeeId,
        violationId: input.violationId,
        status: 'APPROVED',
        date: {
          gte: new Date(repetitionWindowStart(input.date, window)),
          lte: new Date(input.date),
        },
        ...(input.exceptId && { id: { not: input.exceptId } }),
        tenantId,
      },
    });
    return resolveLevel(prior, levelScale(book, employee.levelId, input.violationId, fallback));
  }

  /** What a penalty would be if recorded now (the form's preview). */
  async levelNow(
    tenantId: string,
    input: { employeeId: string; violationId: string; date: string },
    book: RuleBook,
  ): Promise<ViolationLevel> {
    const levels = await this.violationLevels(this.db, tenantId, input.violationId);
    return this.level(this.db, tenantId, input, book, levels);
  }

  async violationLevels(
    client: Prisma.TransactionClient | DatabaseService,
    tenantId: string,
    id: string,
  ) {
    const violation = await client.violation.findUnique({
      where: { id, tenantId },
      select: { isActive: true, levels: true },
    });
    assertSelectable(VIOLATION, violation);
    return violation!.levels as unknown as ViolationLevel[];
  }

  async create(
    actor: TenantActor,
    input: { employeeId: string; violationId: string; date: string; note: string | null },
    book: RuleBook,
  ): Promise<Penalty> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      await this.locks.refuseLocked(tx, tenantId, monthOf(input.date));
      // One writer per employee and violation, so two penalties never take the same level.
      const key = `penalty:${tenantId}:${input.employeeId}:${input.violationId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
      const levels = await this.violationLevels(tx, tenantId, input.violationId);
      const { level, action, days } = await this.level(tx, tenantId, input, book, levels);
      const row = await tx.penaltyRecord.create({
        data: {
          ...input,
          date: new Date(input.date),
          level,
          action,
          days,
          createdBy: actor.userId,
          tenantId,
        },
        select,
      });
      await audit(tx, actor, 'hr.penalty.created', row.id);
      return toPenalty(row);
    });
  }

  /**
   * Approves a pending penalty: its level is worked out again (another penalty may have been
   * approved since it was recorded, or the employee's level changed) and fixed.
   */
  async approve(actor: TenantActor, id: string, book: RuleBook): Promise<Penalty> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      const found = await tx.penaltyRecord.findUnique({
        where: { id, tenantId },
        select: { status: true, employeeId: true, violationId: true, date: true },
      });
      if (!found) throw new HttpException('NOT_FOUND', 404);
      refuseDecided(found.status);
      const date = iso(found.date);
      await this.locks.refuseLocked(tx, tenantId, monthOf(date));
      const key = `penalty:${tenantId}:${found.employeeId}:${found.violationId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
      const levels = (
        await tx.violation.findUniqueOrThrow({
          where: { id: found.violationId, tenantId },
          select: { levels: true },
        })
      ).levels as unknown as ViolationLevel[];
      const { level, action, days } = await this.level(
        tx,
        tenantId,
        { employeeId: found.employeeId, violationId: found.violationId, date, exceptId: id },
        book,
        levels,
      );
      const row = await tx.penaltyRecord.update({
        where: { id, tenantId },
        data: { status: 'APPROVED', level, action, days, decidedAt: new Date(), tenantId },
        select,
      });
      await audit(tx, actor, 'hr.penalty.approved', id);
      return toPenalty(row);
    });
  }

  async cancel(actor: TenantActor, id: string, reason: string): Promise<Penalty> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      const found = await tx.penaltyRecord.findUnique({
        where: { id, tenantId },
        select: { status: true, date: true },
      });
      if (!found) throw new HttpException('NOT_FOUND', 404);
      refuseDecided(found.status);
      await this.locks.refuseLocked(tx, tenantId, monthOf(iso(found.date)));
      const row = await tx.penaltyRecord.update({
        where: { id, tenantId },
        data: { status: 'CANCELLED', cancelReason: reason, decidedAt: new Date(), tenantId },
        select,
      });
      await audit(tx, actor, 'hr.penalty.cancelled', id);
      return toPenalty(row);
    });
  }

  /** The month's approved and pending penalties (payroll). */
  async month(tenantId: string, month: Month): Promise<Penalty[]> {
    const rows = await this.db.penaltyRecord.findMany({
      where: { tenantId, date: monthRange(month), status: { in: ['APPROVED', 'PENDING'] } },
      select,
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toPenalty);
  }
}
