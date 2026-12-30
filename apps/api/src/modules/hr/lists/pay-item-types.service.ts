import { Injectable } from '@nestjs/common';
import type { PayItemType } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import type { PayItemTypesQuery, UpdatePayItemTypeDto } from './pay-item-type.dto';
import { ListItemsService } from './list-items.service';
import { PayItemTypesRepository } from './pay-item-types.repository';
import { PAY_ITEM_TYPE, refuseKindChange } from './pay-item-types.pure';
import { assertSelectable } from './list-names.pure';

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

  /** Types by id, shown or hidden (a run's adjustments keep their names). */
  byIds(tenantId: string, ids: readonly string[]) {
    return this.types.byIds(tenantId, ids);
  }

  /** A shown type a new adjustment may use: 400 `PAY_ITEM_TYPE_NOT_FOUND` / `_HIDDEN` otherwise. */
  async requireSelectable(tenantId: string, id: string): Promise<PayItemType> {
    const [type] = await this.types.byIds(tenantId, [id]);
    assertSelectable(PAY_ITEM_TYPE, type ?? null);
    return type!;
  }
}
