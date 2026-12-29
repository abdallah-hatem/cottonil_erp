import { HttpException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service';

type Client = DatabaseService | Prisma.TransactionClient;

/** Serialises the writes and the approval of one company's month. */
const monthKey = (tenantId: string, month: string) => `month:${tenantId}:${month}`;

/** The months payroll approved (`MonthLock`), per company: HR's records dated in them are final. */
@Injectable()
export class MonthLockRepository {
  constructor(private readonly db: DatabaseService) {}

  async lockedMonths(
    tenantId: string,
    months: readonly string[],
    client: Client = this.db,
  ): Promise<Set<string>> {
    if (!months.length) return new Set();
    const rows = await client.monthLock.findMany({
      where: { tenantId, month: { in: [...new Set(months)] } },
      select: { month: true },
    });
    return new Set(rows.map((r) => r.month));
  }

  /** 409 `MONTH_LOCKED` when the company's `month` is locked, inside the caller's transaction. */
  async refuseLocked(tx: Prisma.TransactionClient, tenantId: string, month: string): Promise<void> {
    // Waits for a payroll approval of the same month that is committing right now.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${monthKey(tenantId, month)},0))`;
    if ((await this.lockedMonths(tenantId, [month], tx)).size)
      throw new HttpException('MONTH_LOCKED', 409);
  }

  async lock(
    tx: Prisma.TransactionClient,
    { tenantId, userId }: { tenantId: string; userId: string },
    month: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${monthKey(tenantId, month)},0))`;
    await tx.monthLock.upsert({
      where: { tenantId_month: { tenantId, month } },
      create: { tenantId, month, lockedBy: userId },
      update: {},
    });
  }

  /** The run's own audit records who approved or returned it. */
  async unlock(tx: Prisma.TransactionClient, tenantId: string, month: string): Promise<void> {
    await tx.monthLock.deleteMany({ where: { tenantId, month } });
  }
}
