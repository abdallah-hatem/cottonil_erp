import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { ListItemsRepository } from './list-items.repository';

/** Departments (§4): HR's list; employees point at one. */
@Injectable()
export class DepartmentsRepository extends ListItemsRepository {
  constructor(db: DatabaseService) {
    super(db, {
      delegate: (client) => client.department,
      audit: 'hr.department',
      code: 'DEPARTMENT',
    });
  }
}
