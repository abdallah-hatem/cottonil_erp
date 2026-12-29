import { HttpException, Injectable } from '@nestjs/common';
import { violationLevelsProblem, type Violation, type ViolationLevel } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { ListItemsService } from '../lists/list-items.service';
import type { CreateViolationDto, UpdateViolationDto } from './penalty.dto';
import { ViolationsRepository } from './violations.repository';

function checkLevels(levels: ViolationLevel[] | undefined) {
  if (levels === undefined) return undefined;
  const clean = levels.map(({ level, action, days }) => ({ level, action, days: days ?? null }));
  if (violationLevelsProblem(clean)) throw new HttpException('INVALID_LEVELS', 400);
  return clean.sort((a, b) => a.level - b.level);
}

@Injectable()
export class ViolationsService extends ListItemsService<Violation> {
  constructor(readonly violations: ViolationsRepository) {
    super(violations);
  }

  add(actor: TenantActor, input: CreateViolationDto) {
    return this.create(actor, { ...input, levels: checkLevels(input.levels) });
  }

  change(actor: TenantActor, id: string, input: UpdateViolationDto) {
    return this.update(actor, id, { ...input, levels: checkLevels(input.levels) });
  }
}
