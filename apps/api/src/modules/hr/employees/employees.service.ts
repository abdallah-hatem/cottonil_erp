import { hireDateProblems, normalizeValue, validRule, type EmployeeSearch } from '@cottonil/shared';
import { Injectable, HttpException } from '@nestjs/common';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { EmployeesRepository } from './employees.repository';
import type { LookupQuery } from '../payroll/lookup.dto';

@Injectable()
export class EmployeesService {
  constructor(private readonly employees: EmployeesRepository) {}

  /** 404 for an unknown employee, else their start date (the preview's month check, §3). */
  async requireEmployee(id: string) {
    const startDate = await this.employees.startDate(id);
    if (!startDate) throw new HttpException('NOT_FOUND', 404);
    return { startDate };
  }

  create(actorId: string, key: string, input: EmployeeDto) {
    if (input.birthDate.startsWith('0000') || input.idExpiryDate?.startsWith('0000'))
      throw new HttpException('INVALID_INPUT', 400);
    const { birthDate, startDate } = hireDateProblems(input.birthDate, input.startDate);
    const problem = birthDate ?? startDate;
    if (problem) throw new HttpException(problem, 400);
    return this.employees.create(actorId, key, input);
  }

  list(query: EmployeeQuery) {
    return this.employees.list(query);
  }

  /** Payroll picker: `1001` and `١٠٠١` both find `EMP-1001`; digits match in either digit set. */
  lookup({ q, page, limit }: LookupQuery) {
    return this.employees.lookup({ q, page, limit });
  }

  search(input: EmployeeSearch) {
    const rules = input.rules.map((r) => ({
      ...r,
      values: r.values.map((value) => normalizeValue(r.field, value)),
    }));
    if (!rules.every(validRule)) throw new HttpException('INVALID_INPUT', 400);
    return this.employees.search({ ...input, rules });
  }
  profile(id: string) {
    return this.employees.profile(id);
  }
}
