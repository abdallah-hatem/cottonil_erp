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
@Module({
  imports: [DatabaseModule],
  controllers: [EmployeesController, ScansController, PayrollController, DepartmentsController],
  providers: [
    EmployeesService,
    EmployeesRepository,
    ScansService,
    ScansRepository,
    DepartmentsService,
    DepartmentsRepository,
  ],
  exports: [EmployeesService],
})
export class HrModule {}
