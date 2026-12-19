import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { EmployeesService } from './employees/employees.service';
import { EmployeesRepository } from './employees/employees.repository';
import { EmployeesController } from './employees/employees.controller';
import { PayrollController } from './payroll/payroll.controller';
import { ScansController, ScansService } from './scans';
import { ScansRepository } from './scans/scans.repository';
import { DepartmentsController } from './lists/departments.controller';
import { DepartmentsRepository } from './lists/departments.repository';
import { DepartmentsService } from './lists/departments.service';
import { PayItemTypesController } from './lists/pay-item-types.controller';
import { PayItemTypesRepository } from './lists/pay-item-types.repository';
import { PayItemTypesService } from './lists/pay-item-types.service';
@Module({
  imports: [DatabaseModule],
  controllers: [
    EmployeesController,
    ScansController,
    PayrollController,
    DepartmentsController,
    PayItemTypesController,
  ],
  providers: [
    EmployeesService,
    EmployeesRepository,
    ScansService,
    ScansRepository,
    DepartmentsService,
    DepartmentsRepository,
    PayItemTypesService,
    PayItemTypesRepository,
  ],
  exports: [EmployeesService],
})
export class HrModule {}
