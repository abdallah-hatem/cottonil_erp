import { Injectable } from '@nestjs/common';
import type { Violation, ViolationLevel } from '@cottonil/shared';
import { DatabaseService } from '../../../database/database.service';
import { ListItemsRepository } from '../lists/list-items.repository';

export const VIOLATION = 'VIOLATION';

/** HR's penalty rules: violations and what each occurrence costs. Names unique per language. */
@Injectable()
export class ViolationsRepository extends ListItemsRepository<Violation> {
  constructor(db: DatabaseService) {
    super(db, {
      delegate: (client) => client.violation,
      audit: 'hr.violation',
      code: VIOLATION,
      select: { note: true, levels: true },
      toItem: (row) => ({
        ...(row as unknown as Violation),
        levels: [...((row.levels as ViolationLevel[] | null) ?? [])].sort(
          (a, b) => a.level - b.level,
        ),
      }),
    });
  }
}
