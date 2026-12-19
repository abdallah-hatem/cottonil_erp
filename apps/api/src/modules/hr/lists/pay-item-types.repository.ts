import { Injectable } from '@nestjs/common';
import type { PayItemType } from '@cottonil/shared';
import { DatabaseService } from '../../../database/database.service';
import { ListItemsRepository } from './list-items.repository';
import { PAY_ITEM_TYPE, payItemTypeFromRow, payItemTypeToData } from './pay-item-types.pure';

/** Pay addition and deduction types (§4): payroll's list; names are unique within a kind. */
@Injectable()
export class PayItemTypesRepository extends ListItemsRepository<PayItemType> {
  constructor(db: DatabaseService) {
    super(db, {
      delegate: (client) => client.payItemType,
      audit: 'payroll.item_type',
      code: PAY_ITEM_TYPE,
      select: { kind: true, defaultAmount: true },
      uniqueWithin: ['kind'],
      toItem: payItemTypeFromRow,
      toData: payItemTypeToData,
    });
  }
}
