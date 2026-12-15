import { Injectable, HttpException } from '@nestjs/common';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { EmployeesRepository } from './employees.repository';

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
}
