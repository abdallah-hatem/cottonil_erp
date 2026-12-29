import { Injectable } from '@nestjs/common';
import type { Month } from '@cottonil/shared';
import type { LevelQuery, PenaltyDto, RecordsQuery } from './penalty.dto';
import { PenaltiesRepository } from './penalties.repository';
import type { TenantActor } from '../../../core/audit';
import { LevelsService } from '../levels/levels.service';

/**
 * Penalties (school ERP §4): HR records one for an employee's violation; the level is the number
 * of approved earlier penalties for the same violation inside the repetition window, plus one, and
 * the level's action and days follow from the violation's rules. Approved day deductions and
 * suspensions come off the month's pay.
 */
@Injectable()
export class PenaltiesService {
  constructor(
    private readonly penalties: PenaltiesRepository,
    private readonly levels: LevelsService,
  ) {}

  /** The company's rules and each level's own: an employee's level decides scale and window. */
  private book(tenantId: string) {
    return this.levels.book(tenantId);
  }

  list(tenantId: string, query: RecordsQuery) {
    return this.penalties.page(tenantId, query);
  }

  async preview(tenantId: string, query: LevelQuery) {
    return this.penalties.levelNow(tenantId, query, await this.book(tenantId));
  }

  async create(actor: TenantActor, input: PenaltyDto) {
    return this.penalties.create(
      actor,
      { ...input, note: input.note ?? null },
      await this.book(actor.tenantId),
    );
  }

  async approve(actor: TenantActor, id: string) {
    return this.penalties.approve(actor, id, await this.book(actor.tenantId));
  }

  cancel(actor: TenantActor, id: string, reason: string) {
    return this.penalties.cancel(actor, id, reason);
  }

  /** The month's approved and pending penalties (payroll). */
  forMonth(tenantId: string, month: Month) {
    return this.penalties.month(tenantId, month);
  }
}
