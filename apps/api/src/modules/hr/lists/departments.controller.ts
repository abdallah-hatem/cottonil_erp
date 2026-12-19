import { Controller } from '@nestjs/common';
import { RequirePermission } from '../../../core/auth';
import { DepartmentsService } from './departments.service';
import { ListItemsController } from './list-items.controller';

/** `/hr/departments` (§4): HR adds, renames, reorders, hides and shows. No DELETE. */
@RequirePermission('hr')
@Controller('hr/departments')
export class DepartmentsController extends ListItemsController {
  constructor(departments: DepartmentsService) {
    super(departments);
  }
}
