import { Injectable } from '@nestjs/common';
import { DEFAULT_TAX_RULES, type TaxRules } from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';

/** The settings row has no uuid of its own; a fixed one names it in the company's trail. */
const TAX_RULES_RECORD = '00000000-0000-4000-8000-000000000002';

/** Accounting's tax and insurance rules: one row per company, the defaults until saved. */
@Injectable()
export class TaxRulesRepository {
  constructor(private readonly db: DatabaseService) {}

  async get(tenantId: string): Promise<TaxRules & { updatedAt: string | null }> {
    const row = await this.db.taxSettings.findUnique({ where: { tenantId } });
    if (!row) return { ...DEFAULT_TAX_RULES, updatedAt: null };
    return { ...(row.rules as unknown as TaxRules), updatedAt: row.updatedAt.toISOString() };
  }

  async save(actor: TenantActor, rules: TaxRules) {
    const { tenantId, userId } = actor;
    const json = JSON.parse(JSON.stringify(rules)) as object;
    await this.db.$transaction(async (tx) => {
      await tx.taxSettings.upsert({
        where: { tenantId },
        create: { tenantId, rules: json, updatedBy: userId },
        update: { rules: json, updatedBy: userId },
      });
      await audit(tx, actor, 'accounting.tax_rules.updated', TAX_RULES_RECORD);
    });
    return this.get(tenantId);
  }
}
