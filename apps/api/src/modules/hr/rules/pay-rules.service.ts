import { HttpException, Injectable } from '@nestjs/common';
import { cleanPayRules, payRulesIssues, type PayRules } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { PayRulesRepository } from './pay-rules.repository';

/**
 * The rules payroll applies to HR's attendance and penalties (school ERP §5–§7): the day divisor,
 * absence and lateness deductions, overtime and the penalty repetition window.
 */
@Injectable()
export class PayRulesService {
  constructor(private readonly rules: PayRulesRepository) {}

  get(tenantId: string) {
    return this.rules.get(tenantId);
  }

  async current(tenantId: string): Promise<PayRules> {
    const { updatedAt: _u, ...rules } = await this.rules.get(tenantId);
    return rules;
  }

  async repetitionWindow(tenantId: string) {
    return (await this.current(tenantId)).repetitionWindow;
  }

  save(actor: TenantActor, rules: PayRules) {
    const clean = cleanPayRules(rules);
    const issues = payRulesIssues(clean);
    if (issues.length) throw new HttpException('INVALID_RULES', 400);
    return this.rules.save(actor, clean);
  }
}
