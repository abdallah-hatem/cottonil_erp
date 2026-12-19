import { Injectable } from '@nestjs/common';
import { DepartmentsRepository } from './departments.repository';
import { ListItemsService } from './list-items.service';

@Injectable()
export class DepartmentsService extends ListItemsService {
  constructor(departments: DepartmentsRepository) {
    super(departments);
  }
}
