import { HttpException, Injectable } from '@nestjs/common';
import { incentiveValueValid, type IncentiveType } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { ListItemsService } from '../lists/list-items.service';
import type { CreateIncentiveTypeDto, UpdateIncentiveTypeDto } from './incentive.dto';
import { IncentiveTypesRepository } from './incentive-types.repository';

@Injectable()
export class IncentiveTypesService extends ListItemsService<IncentiveType> {
  constructor(private readonly types: IncentiveTypesRepository) {
    super(types);
  }

  add(actor: TenantActor, input: CreateIncentiveTypeDto) {
    if (!incentiveValueValid(input.basis, input.value))
      throw new HttpException('INVALID_VALUE', 400);
    return this.create(actor, input);
  }

  /** A new basis needs a value that fits it; the pair is checked together. */
  async change(actor: TenantActor, id: string, input: UpdateIncentiveTypeDto) {
    if (input.basis !== undefined || input.value !== undefined) {
      const [current] = await this.types.byIds(actor.tenantId, [id]);
      if (!current) throw new HttpException('NOT_FOUND', 404);
      if (!incentiveValueValid(input.basis ?? current.basis, input.value ?? current.value))
        throw new HttpException('INVALID_VALUE', 400);
    }
    return this.update(actor, id, input);
  }

  /** The shown rules payroll grants by itself (perfect attendance). */
  async automatic(tenantId: string): Promise<IncentiveType[]> {
    return (await this.types.all(tenantId, false)).filter((t) => t.trigger !== 'MANUAL');
  }
}
