import { Injectable } from '@nestjs/common';
import type { Month } from '@cottonil/shared';
import type { IncentiveDto } from './incentive.dto';
import type { RecordsQuery } from '../penalties/penalty.dto';
import { IncentiveTypesService } from './incentive-types.service';
import { IncentivesRepository } from './incentives.repository';
import type { TenantActor } from '../../../core/audit';
import { LevelsService } from '../levels/levels.service';

/**
 * Incentives, the counterpart of penalties: HR grants one of a rule to an employee on a date; once
 * approved, payroll adds it to that month's gross. Rules marked perfect attendance are granted by
 * payroll itself.
 */
@Injectable()
export class IncentivesService {
  constructor(
    private readonly incentives: IncentivesRepository,
    private readonly types: IncentiveTypesService,
    private readonly levels: LevelsService,
  ) {}

  list(tenantId: string, query: RecordsQuery) {
    return this.incentives.page(tenantId, query);
  }

  async create(actor: TenantActor, input: IncentiveDto) {
    return this.incentives.create(
      actor,
      { ...input, note: input.note ?? null },
      await this.levels.book(actor.tenantId),
    );
  }

  approve(actor: TenantActor, id: string) {
    return this.incentives.decide(actor, id, { status: 'APPROVED' });
  }

  cancel(actor: TenantActor, id: string, reason: string) {
    return this.incentives.decide(actor, id, { status: 'CANCELLED', reason });
  }

  /** The month's approved and pending incentives, and the automatic rules (payroll). */
  async forMonth(tenantId: string, month: Month) {
    const [records, automatic] = await Promise.all([
      this.incentives.month(tenantId, month),
      this.types.automatic(tenantId),
    ]);
    return { records, automatic };
  }
}
