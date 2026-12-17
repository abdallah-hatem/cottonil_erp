import { normalizeDigits, normalizeValue, validRule, type EmployeeSearch } from '@cottonil/shared';
import { Injectable, HttpException } from '@nestjs/common';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { EmployeesRepository } from './employees.repository';
import type { LookupQuery } from '../payroll/lookup.dto';

@Injectable()
export class EmployeesService {
  constructor(private readonly employees: EmployeesRepository) {}

  async requireEmployee(id: string) {
    if (!(await this.employees.exists(id))) throw new HttpException('NOT_FOUND', 404);
  }

  create(actorId: string, key: string, input: EmployeeDto) {
    if (input.birthDate >= input.startDate || input.birthDate.startsWith('0000')) {
      throw new HttpException('INVALID_INPUT', 400);
    }
    return this.employees.create(actorId, key, input);
  }

  list(query: EmployeeQuery) {
    return this.employees.list(query);
  }

  /** Payroll picker: `1001` and `١٠٠١` both find `EMP-1001`; names keep their own digits. */
  lookup({ q, page, limit }: LookupQuery) {
    const terms = q ? [...new Set([q, normalizeDigits(q)])] : [];
    return this.employees.lookup({ terms, page, limit });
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
