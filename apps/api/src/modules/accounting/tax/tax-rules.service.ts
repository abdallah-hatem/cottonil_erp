import { HttpException, Injectable } from '@nestjs/common';
import { taxRulesIssues, type TaxRules } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { TaxRulesRepository } from './tax-rules.repository';

/**
 * Salary tax, the martyrs' fund and social insurance rates (Egyptian law, set each January by
 * accounting). Payroll calculates every draft run with the rules in force and keeps them on it.
 */
@Injectable()
export class TaxRulesService {
  constructor(private readonly rules: TaxRulesRepository) {}

  get(tenantId: string) {
    return this.rules.get(tenantId);
  }

  async current(tenantId: string): Promise<TaxRules> {
    const { updatedAt: _u, ...rules } = await this.rules.get(tenantId);
    return rules;
  }

  save(actor: TenantActor, input: TaxRules) {
    const clean: TaxRules = {
      brackets: input.brackets.map(({ width, percent }) => ({ width, percent })),
      personalExemption: input.personalExemption,
      martyrPercent: input.martyrPercent,
      insurance: {
        employeePercent: input.insurance.employeePercent,
        employerPercent: input.insurance.employerPercent,
        minWage: input.insurance.minWage,
        maxWage: input.insurance.maxWage,
      },
    };
    if (taxRulesIssues(clean).length) throw new HttpException('INVALID_RULES', 400);
    return this.rules.save(actor, clean);
  }
}
