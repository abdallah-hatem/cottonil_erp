import { HttpException, Injectable } from '@nestjs/common';
import {
  cleanPayRules,
  incentiveValueValid,
  payRulesIssues,
  violationLevelsProblem,
  type EmployeeLevel,
  type PayRules,
  type RuleBook,
  type ViolationLevel,
} from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { ListItemsService } from '../lists/list-items.service';
import { PayRulesService } from '../rules/pay-rules.service';
import { LevelsRepository } from './levels.repository';

/**
 * Employee levels: each employee is set to one, and each level may have its own attendance rules,
 * its own penalty scale per violation and its own value per incentive rule. What a level leaves
 * unset follows the company default (Attendance rules, Penalty rules, Incentive rules).
 */
@Injectable()
export class LevelsService extends ListItemsService<EmployeeLevel> {
  constructor(
    private readonly levels: LevelsRepository,
    private readonly defaults: PayRulesService,
  ) {
    super(levels);
  }

  rules(tenantId: string, id: string) {
    return this.levels.rules(tenantId, id);
  }

  /** The level's own attendance rules; `null` returns it to the company default. */
  setPayRules(actor: TenantActor, id: string, rules: PayRules | null) {
    const clean = rules && cleanPayRules(rules);
    if (clean && payRulesIssues(clean).length) throw new HttpException('INVALID_RULES', 400);
    return this.levels.setPayRules(actor, id, clean);
  }

  setScale(actor: TenantActor, id: string, violationId: string, levels: ViolationLevel[] | null) {
    const clean =
      levels &&
      levels
        .map(({ level, action, days }) => ({ level, action, days: days ?? null }))
        .sort((a, b) => a.level - b.level);
    if (clean && violationLevelsProblem(clean)) throw new HttpException('INVALID_LEVELS', 400);
    return this.levels.setScale(actor, id, violationId, clean);
  }

  async setIncentive(actor: TenantActor, id: string, typeId: string, value: number | null) {
    if (value !== null) {
      const basis = await this.levels.incentiveBasis(actor.tenantId, typeId);
      if (!basis) throw new HttpException('INCENTIVE_TYPE_NOT_FOUND', 400);
      if (!incentiveValueValid(basis, value)) throw new HttpException('INVALID_VALUE', 400);
    }
    return this.levels.setIncentive(actor, id, typeId, value);
  }

  /** 400 for a level a new or edited employee may not be given. */
  refuseUnselectable(tenantId: string, id: string) {
    return this.levels.refuseUnselectable(tenantId, id);
  }

  /** The company's default rules and every level's overrides (penalties, incentives, payroll). */
  async book(tenantId: string): Promise<RuleBook> {
    const [defaults, levels] = await Promise.all([
      this.defaults.current(tenantId),
      this.levels.book(tenantId),
    ]);
    return { defaults, levels };
  }
}
