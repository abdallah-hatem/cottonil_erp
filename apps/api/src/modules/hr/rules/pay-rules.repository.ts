import { Injectable } from '@nestjs/common';
import { DEFAULT_PAY_RULES, normalizePayRules, type PayRules } from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';

/** The settings row has no uuid of its own; a fixed one names it in the company's trail. */
const PAY_RULES_RECORD = '00000000-0000-4000-8000-000000000001';

/** HR's attendance, lateness and penalty rules: one row per company, the defaults until saved. */
@Injectable()
export class PayRulesRepository {
  constructor(private readonly db: DatabaseService) {}

  async get(tenantId: string): Promise<PayRules & { updatedAt: string | null }> {
    const row = await this.db.payRuleSettings.findUnique({ where: { tenantId } });
    if (!row) return { ...DEFAULT_PAY_RULES, updatedAt: null };
    return { ...normalizePayRules(row.rules), updatedAt: row.updatedAt.toISOString() };
  }

  async save(actor: TenantActor, rules: PayRules) {
    const { tenantId, userId } = actor;
    const json = JSON.parse(JSON.stringify(rules)) as object;
    await this.db.$transaction(async (tx) => {
      await tx.payRuleSettings.upsert({
        where: { tenantId },
        create: { tenantId, rules: json, updatedBy: userId },
        update: { rules: json, updatedBy: userId },
      });
      await audit(tx, actor, 'hr.pay_rules.updated', PAY_RULES_RECORD);
    });
    return this.get(tenantId);
  }
}
