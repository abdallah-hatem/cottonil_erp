import { HttpException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  levelIncentive,
  type Incentive,
  type Month,
  type Paginated,
  type RecordStatus,
  type RuleBook,
} from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { assertSelectable } from '../lists/list-names.pure';
import { MonthLockRepository } from '../month-lock/month-lock.repository';
import { decimal, iso, monthOf, monthRange, refuseDecided } from '../month-lock/records.pure';
import { INCENTIVE_TYPE } from './incentive-types.repository';

const select = {
  id: true,
  employee: { select: { id: true, code: true, fullName: true } },
  type: { select: { id: true, nameEn: true, nameAr: true } },
  date: true,
  status: true,
  basis: true,
  value: true,
  note: true,
  cancelReason: true,
  createdAt: true,
} as const;

type Row = Prisma.IncentiveRecordGetPayload<{ select: typeof select }>;

const toIncentive = (row: Row): Incentive => ({
  ...row,
  date: iso(row.date),
  value: decimal(row.value) ?? 0,
  createdAt: row.createdAt.toISOString(),
});

/** Incentives HR grants. Pending until approved or cancelled; never deleted. */
@Injectable()
export class IncentivesRepository {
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
  ): Promise<Paginated<Incentive>> {
    const where: Prisma.IncentiveRecordWhereInput = {
      date: monthRange(query.month),
      ...(query.status && { status: query.status }),
      ...(query.employeeId && { employeeId: query.employeeId }),
      tenantId,
    };
    const { page, limit } = query;
    const [total, rows] = await this.db.$transaction([
      this.db.incentiveRecord.count({ where }),
      this.db.incentiveRecord.findMany({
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
      data: rows.map(toIncentive),
    };
  }

  async create(
    actor: TenantActor,
    input: { employeeId: string; typeId: string; date: string; note: string | null },
    book: RuleBook,
  ): Promise<Incentive> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      await this.locks.refuseLocked(tx, tenantId, monthOf(input.date));
      const employee = await tx.employee.findUnique({
        where: { id: input.employeeId, tenantId },
        select: { levelId: true },
      });
      if (!employee) throw new HttpException('NOT_FOUND', 404);
      const type = await tx.incentiveType.findUnique({
        where: { id: input.typeId, tenantId },
        select: { isActive: true, basis: true, value: true, trigger: true },
      });
      assertSelectable(INCENTIVE_TYPE, type);
      // Payroll grants an automatic rule by itself; recording it by hand would pay it twice.
      if (type!.trigger !== 'MANUAL') throw new HttpException('INCENTIVE_TYPE_AUTOMATIC', 400);
      const row = await tx.incentiveRecord.create({
        data: {
          ...input,
          date: new Date(input.date),
          basis: type!.basis,
          // The employee's level's own value for this rule, else the rule's.
          value: levelIncentive(book, employee.levelId, input.typeId, decimal(type!.value) ?? 0),
          createdBy: actor.userId,
          tenantId,
        },
        select,
      });
      await audit(tx, actor, 'hr.incentive.created', row.id);
      return toIncentive(row);
    });
  }

  async decide(
    actor: TenantActor,
    id: string,
    decision: { status: 'APPROVED' } | { status: 'CANCELLED'; reason: string },
  ): Promise<Incentive> {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      const found = await tx.incentiveRecord.findUnique({
        where: { id, tenantId },
        select: { status: true, date: true },
      });
      if (!found) throw new HttpException('NOT_FOUND', 404);
      refuseDecided(found.status);
      await this.locks.refuseLocked(tx, tenantId, monthOf(iso(found.date)));
      const row = await tx.incentiveRecord.update({
        where: { id, tenantId },
        data: {
          status: decision.status,
          decidedAt: new Date(),
          ...(decision.status === 'CANCELLED' && { cancelReason: decision.reason }),
          tenantId,
        },
        select,
      });
      const action = decision.status === 'APPROVED' ? 'approved' : 'cancelled';
      await audit(tx, actor, `hr.incentive.${action}`, id);
      return toIncentive(row);
    });
  }

  /** The month's approved and pending incentives (payroll). */
  async month(tenantId: string, month: Month): Promise<Incentive[]> {
    const rows = await this.db.incentiveRecord.findMany({
      where: { tenantId, date: monthRange(month), status: { in: ['APPROVED', 'PENDING'] } },
      select,
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toIncentive);
  }
}
