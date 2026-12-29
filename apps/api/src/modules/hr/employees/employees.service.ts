import { hireDateProblems, normalizeValue, validRule, type EmployeeSearch } from '@cottonil/shared';
import { Injectable, HttpException } from '@nestjs/common';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import type { TenantActor } from '../../../core/audit';
import { EmployeesRepository } from './employees.repository';
import type { LookupQuery } from '../payroll/lookup.dto';

@Injectable()
export class EmployeesService {
  constructor(private readonly employees: EmployeesRepository) {}

  /**
   * 404 for an unknown employee (or another tenant's), else their start date (the preview's month
   * check, §3).
   */
  async requireEmployee(tenantId: string, id: string) {
    const startDate = await this.employees.startDate(tenantId, id);
    if (!startDate) throw new HttpException('NOT_FOUND', 404);
    return { startDate };
  }

  create(actor: TenantActor, key: string, input: EmployeeDto) {
    if (input.birthDate.startsWith('0000') || input.idExpiryDate?.startsWith('0000'))
      throw new HttpException('INVALID_INPUT', 400);
    const { birthDate, startDate } = hireDateProblems(input.birthDate, input.startDate);
    const problem = birthDate ?? startDate;
    if (problem) throw new HttpException(problem, 400);
    return this.employees.create(actor, key, input);
  }

  list(tenantId: string, query: EmployeeQuery) {
    return this.employees.list(tenantId, query);
  }

  /** Payroll picker: `1001` and `١٠٠١` both find `EMP-1001`; digits match in either digit set. */
  lookup(tenantId: string, { q, page, limit }: LookupQuery) {
    return this.employees.lookup(tenantId, { q, page, limit });
  }

  search(tenantId: string, input: EmployeeSearch) {
    const rules = input.rules.map((r) => ({
      ...r,
      values: r.values.map((value) => normalizeValue(r.field, value)),
    }));
    if (!rules.every(validRule)) throw new HttpException('INVALID_INPUT', 400);
    return this.employees.search(tenantId, { ...input, rules });
  }
  profile(tenantId: string, id: string) {
    return this.employees.profile(tenantId, id);
  }
}
