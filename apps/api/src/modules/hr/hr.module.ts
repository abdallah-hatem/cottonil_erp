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
import { MonthLockRepository } from './month-lock/month-lock.repository';
import { MonthLockService } from './month-lock/month-lock.service';
import { AttendanceController } from './attendance/attendance.controller';
import { AttendanceRepository } from './attendance/attendance.repository';
import { AttendanceService } from './attendance/attendance.service';
import { PayRulesController } from './rules/pay-rules.controller';
import { PayRulesRepository } from './rules/pay-rules.repository';
import { PayRulesService } from './rules/pay-rules.service';
import { ViolationsController } from './penalties/violations.controller';
import { ViolationsRepository } from './penalties/violations.repository';
import { ViolationsService } from './penalties/violations.service';
import { PenaltiesController } from './penalties/penalties.controller';
import { PenaltiesRepository } from './penalties/penalties.repository';
import { PenaltiesService } from './penalties/penalties.service';
import { IncentiveTypesController } from './incentives/incentive-types.controller';
import { IncentiveTypesRepository } from './incentives/incentive-types.repository';
import { IncentiveTypesService } from './incentives/incentive-types.service';
import { IncentivesController } from './incentives/incentives.controller';
import { IncentivesRepository } from './incentives/incentives.repository';
import { IncentivesService } from './incentives/incentives.service';
import { DocumentSettingsController, DocumentsController } from './documents/documents.controller';
import { DocumentsRepository } from './documents/documents.repository';
import { DocumentsService } from './documents/documents.service';
import { LevelsController } from './levels/levels.controller';
import { AdmsController, DevicesController } from './devices/devices.controller';
import { DevicesRepository } from './devices/devices.repository';
import { DevicesService } from './devices/devices.service';
import { LevelsRepository } from './levels/levels.repository';
import { LevelsService } from './levels/levels.service';
@Module({
  imports: [DatabaseModule],
  controllers: [
    EmployeesController,
    ScansController,
    PayrollController,
    DepartmentsController,
    PayItemTypesController,
    AttendanceController,
    PayRulesController,
    ViolationsController,
    PenaltiesController,
    IncentiveTypesController,
    IncentivesController,
    LevelsController,
    DevicesController,
    AdmsController,
    DocumentsController,
    DocumentSettingsController,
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
    MonthLockService,
    MonthLockRepository,
    AttendanceService,
    AttendanceRepository,
    PayRulesService,
    PayRulesRepository,
    ViolationsService,
    ViolationsRepository,
    PenaltiesService,
    PenaltiesRepository,
    IncentiveTypesService,
    IncentiveTypesRepository,
    IncentivesService,
    IncentivesRepository,
    LevelsService,
    LevelsRepository,
    DevicesService,
    DevicesRepository,
    DocumentsService,
    DocumentsRepository,
  ],
  exports: [
    EmployeesService,
    AttendanceService,
    PayRulesService,
    PenaltiesService,
    IncentivesService,
    MonthLockService,
    PayItemTypesService,
    LevelsService,
  ],
})
export class HrModule {}
