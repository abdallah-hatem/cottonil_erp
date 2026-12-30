import { Injectable } from '@nestjs/common';
import type { IncentiveType } from '@cottonil/shared';
import { DatabaseService } from '../../../database/database.service';
import { ListItemsRepository } from '../lists/list-items.repository';
import { decimal } from '../month-lock/records.pure';

export const INCENTIVE_TYPE = 'INCENTIVE_TYPE';

/** HR's incentive rules. Names unique per language. */
@Injectable()
export class IncentiveTypesRepository extends ListItemsRepository<IncentiveType> {
  constructor(db: DatabaseService) {
    super(db, {
      delegate: (client) => client.incentiveType,
      audit: 'hr.incentive_type',
      code: INCENTIVE_TYPE,
      select: { basis: true, value: true, trigger: true },
      toItem: (row) => ({
        ...(row as unknown as IncentiveType),
        value: decimal(row.value as never) ?? 0,
      }),
    });
  }
}
