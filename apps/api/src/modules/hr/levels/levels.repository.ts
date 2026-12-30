import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  normalizePayRules,
  type EmployeeLevel,
  type LevelRules,
  type PayRules,
  type RuleBook,
  type ViolationLevel,
} from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { ListItemsRepository } from '../lists/list-items.repository';
import { assertSelectable, listItemSelect } from '../lists/list-names.pure';
import { decimal } from '../month-lock/records.pure';

export const LEVEL = 'LEVEL';

const toLevel = (row: Record<string, unknown>): EmployeeLevel => {
  const { payRules, ...rest } = row;
  return { ...(rest as unknown as EmployeeLevel), customRules: payRules !== null };
};

/**
 * Employee levels (grades), a managed list like departments, and what each overrides: its
 * attendance rules, its penalty scale per violation and its value per incentive rule.
 */
@Injectable()
export class LevelsRepository extends ListItemsRepository<EmployeeLevel> {
  constructor(db: DatabaseService) {
    super(db, {
      delegate: (client) => client.employeeLevel,
      audit: 'hr.level',
      code: LEVEL,
      select: { payRules: true },
      toItem: toLevel,
    });
  }

  /** 400 `LEVEL_NOT_FOUND` / `LEVEL_HIDDEN` for a level an employee may not be given. */
  async refuseUnselectable(tenantId: string, id: string) {
    const row = await this.db.employeeLevel.findUnique({
      where: { id, tenantId },
      select: { isActive: true },
    });
    assertSelectable(LEVEL, row);
  }

  async rules(tenantId: string, id: string): Promise<LevelRules> {
    const row = await this.db.employeeLevel.findUnique({
      where: { id, tenantId },
      select: {
        ...listItemSelect,
        payRules: true,
        scales: { select: { violationId: true, levels: true } },
        incentives: { select: { typeId: true, value: true } },
      },
    });
    if (!row) throw new HttpException('NOT_FOUND', 404);
    const { scales, incentives, ...level } = row;
    return {
      level: toLevel(level),
      payRules: row.payRules === null ? null : normalizePayRules(row.payRules),
      scales: scales.map((s) => ({
        violationId: s.violationId,
        levels: s.levels as unknown as ViolationLevel[],
      })),
      incentives: incentives.map((i) => ({ typeId: i.typeId, value: decimal(i.value) ?? 0 })),
    };
  }

  private async saveRules(
    actor: TenantActor,
    id: string,
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    const { tenantId } = actor;
    await this.db.$transaction(async (tx) => {
      if (!(await tx.employeeLevel.count({ where: { id, tenantId } })))
        throw new HttpException('NOT_FOUND', 404);
      await work(tx);
      await audit(tx, actor, 'hr.level.rules_updated', id);
    });
    return this.rules(tenantId, id);
  }

  setPayRules(actor: TenantActor, id: string, rules: PayRules | null) {
    const { tenantId } = actor;
    return this.saveRules(actor, id, async (tx) => {
      await tx.employeeLevel.update({
        where: { id, tenantId },
        data: {
          tenantId,
          payRules:
            rules === null
              ? Prisma.DbNull
              : (JSON.parse(JSON.stringify(rules)) as Prisma.InputJsonValue),
        },
      });
    });
  }

  setScale(actor: TenantActor, id: string, violationId: string, levels: ViolationLevel[] | null) {
    const { tenantId } = actor;
    return this.saveRules(actor, id, async (tx) => {
      if (levels === null) {
        await tx.levelPenaltyScale.deleteMany({ where: { tenantId, levelId: id, violationId } });
        return;
      }
      if (!(await tx.violation.count({ where: { id: violationId, tenantId } })))
        throw new HttpException('VIOLATION_NOT_FOUND', 400);
      const json = JSON.parse(JSON.stringify(levels)) as object;
      await tx.levelPenaltyScale.upsert({
        where: { levelId_violationId: { levelId: id, violationId }, tenantId },
        create: { tenantId, levelId: id, violationId, levels: json },
        update: { tenantId, levels: json },
      });
    });
  }

  /** The incentive rule's basis (to check a value against), or null when there is no such rule. */
  async incentiveBasis(tenantId: string, typeId: string) {
    const row = await this.db.incentiveType.findUnique({
      where: { id: typeId, tenantId },
      select: { basis: true },
    });
    return row?.basis ?? null;
  }

  setIncentive(actor: TenantActor, id: string, typeId: string, value: number | null) {
    const { tenantId } = actor;
    return this.saveRules(actor, id, async (tx) => {
      if (value === null) {
        await tx.levelIncentiveValue.deleteMany({ where: { tenantId, levelId: id, typeId } });
        return;
      }
      await tx.levelIncentiveValue.upsert({
        where: { levelId_typeId: { levelId: id, typeId }, tenantId },
        create: { tenantId, levelId: id, typeId, value },
        update: { tenantId, value },
      });
    });
  }

  /** Every level's overrides, by level id (the defaults are added by the service). */
  async book(tenantId: string): Promise<RuleBook['levels']> {
    const rows = await this.db.employeeLevel.findMany({
      where: { tenantId },
      select: {
        id: true,
        nameEn: true,
        nameAr: true,
        payRules: true,
        scales: { select: { violationId: true, levels: true } },
        incentives: { select: { typeId: true, value: true } },
      },
    });
    return Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          ref: { id: r.id, nameEn: r.nameEn, nameAr: r.nameAr },
          pay: r.payRules === null ? null : normalizePayRules(r.payRules),
          scales: Object.fromEntries(
            r.scales.map((s) => [s.violationId, s.levels as unknown as ViolationLevel[]]),
          ),
          incentives: Object.fromEntries(
            r.incentives.map((i) => [i.typeId, decimal(i.value) ?? 0]),
          ),
        },
      ]),
    );
  }
}
