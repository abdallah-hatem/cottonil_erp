import { Injectable } from '@nestjs/common';
import type { PayItemType, PreviewInput, PreviewLine } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import type { PayItemTypesQuery, UpdatePayItemTypeDto } from './pay-item-type.dto';
import { ListItemsService } from './list-items.service';
import { PayItemTypesRepository } from './pay-item-types.repository';
import { refuseKindChange, typedLines } from './pay-item-types.pure';

@Injectable()
export class PayItemTypesService extends ListItemsService<PayItemType> {
  constructor(private readonly types: PayItemTypesRepository) {
    super(types);
  }

  /** The list, or one kind of it (`?kind=`). */
  list(tenantId: string, query: PayItemTypesQuery) {
    return this.read(tenantId, query, query.kind ? { kind: query.kind } : {});
  }

  /** Never the kind (§4). */
  change(actor: TenantActor, id: string, input: UpdatePayItemTypeDto) {
    refuseKindChange(input);
    const { kind: _kind, ...rest } = input;
    return this.update(actor, id, rest);
  }

  /**
   * The preview's lines checked against their types and echoed with the types' names (§4). Reads
   * only: the preview keeps nothing (§3).
   */
  async lines(
    tenantId: string,
    input: Pick<PreviewInput, 'additions' | 'deductions'>,
  ): Promise<{ additions: PreviewLine[]; deductions: PreviewLine[] }> {
    const ids = [...input.additions, ...input.deductions].map((line) => line.typeId);
    const types = new Map((await this.types.byIds(tenantId, ids)).map((type) => [type.id, type]));
    return {
      additions: typedLines('ADDITION', input.additions, types),
      deductions: typedLines('DEDUCTION', input.deductions, types),
    };
  }
}
