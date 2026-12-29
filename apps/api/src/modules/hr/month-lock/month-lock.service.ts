import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { TenantActor } from '../../../core/audit';
import { MonthLockRepository } from './month-lock.repository';

/**
 * Locks a company's month when payroll approves it and unlocks it when accounting returns the run.
 * HR's attendance, penalty and incentive writes dated in a locked month are refused with 409
 * `MONTH_LOCKED`. Payroll calls this inside its own transaction, so the run and the lock commit
 * together.
 */
@Injectable()
export class MonthLockService {
  constructor(private readonly locks: MonthLockRepository) {}

  lock(tx: Prisma.TransactionClient, actor: TenantActor, month: string) {
    return this.locks.lock(tx, actor, month);
  }

  unlock(tx: Prisma.TransactionClient, tenantId: string, month: string) {
    return this.locks.unlock(tx, tenantId, month);
  }

  async isLocked(tenantId: string, month: string): Promise<boolean> {
    return (await this.locks.lockedMonths(tenantId, [month])).size > 0;
  }
}
