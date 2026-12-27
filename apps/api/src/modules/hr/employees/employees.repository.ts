import type { EmployeeSearch, EmployeeCard, EmployeeProfile } from '@cottonil/shared';
import { ageOn, cairoDay, searchWhere, startState, textSearch } from './employee-search';
import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { audit, firstAuditAt } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { DepartmentsRepository } from '../lists/departments.repository';
import { listItemRef } from '../lists/list-names.pure';
import type {
  Employee,
  Paginated,
  Religion,
  EmployeeSummary,
  PayrollEmployeeOption,
} from '@cottonil/shared';
const summary = {
  id: true,
  fullName: true,
  department: listItemRef,
  jobTitle: true,
  startDate: true,
} as const;
// The payroll lookup shows these four only — never identity or profile fields (§3).
const option = { id: true, code: true, fullName: true, department: listItemRef } as const;
const details = {
  ...summary,
  code: true,
  birthDate: true,
  nationalId: true,
  motherName: true,
  address: true,
  religion: true,
  idExpiryDate: true,
} as const;
const iso = (date: Date) => date.toISOString().slice(0, 10);
/** The stored row's dates as `YYYY-MM-DD`, and its religion as the code it was saved as. */
function dated<
  R extends {
    birthDate: Date;
    startDate: Date;
    idExpiryDate: Date | null;
    religion: string | null;
  },
>(row: R) {
  return {
    ...row,
    birthDate: iso(row.birthDate),
    startDate: iso(row.startDate),
    idExpiryDate: row.idExpiryDate && iso(row.idExpiryDate),
    religion: row.religion as Religion | null,
  };
}
@Injectable()
export class EmployeesRepository {
  constructor(
    private db: DatabaseService,
    private departments: DepartmentsRepository,
  ) {}
  /** The employee's start date, or null when there is no such employee. */
  async startDate(id: string) {
    const row = await this.db.employee.findUnique({ where: { id }, select: { startDate: true } });
    return row && iso(row.startDate);
  }
  async create(createdBy: string, requestKey: string, input: EmployeeDto): Promise<Employee> {
    const { fullName, nationalId, birthDate, departmentId, jobTitle, startDate, scanIds } = input;
    const fields = {
      fullName,
      nationalId,
      birthDate: new Date(birthDate),
      motherName: input.motherName || null,
      address: input.address || null,
      religion: input.religion || null,
      idExpiryDate: input.idExpiryDate ? new Date(input.idExpiryDate) : null,
      departmentId,
      jobTitle,
      startDate: new Date(startDate),
    };
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([fields, [...scanIds].sort()]))
      .digest('hex');
    try {
      const row = await this.db.$transaction(async (tx) => {
        // Serialize retries for this actor and key before looking at single-use scan IDs.
        const lock = createdBy + requestKey.toLowerCase();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
        const prior = await tx.employee.findUnique({
          where: { createdBy_requestKey: { createdBy, requestKey } },
          select: { ...details, fingerprint: true },
        });
        if (prior) {
          const { fingerprint: previous, ...employee } = prior;
          if (previous !== fingerprint) throw new HttpException('KEY_REUSED', 409);
          return employee;
        }
        // After the replay check: a retry of a hire whose department was hidden since still replays.
        await this.departments.requireSelectable(tx, departmentId);
        const consumed = await tx.scan.deleteMany({
          where: { id: { in: scanIds }, userId: createdBy, expiresAt: { gt: new Date() } },
        });
        if (consumed.count !== scanIds.length) throw new HttpException('NOT_FOUND', 404);
        const employee = await tx.employee.create({
          data: { ...fields, createdBy, requestKey, fingerprint },
          select: details,
        });
        await audit(tx, createdBy, 'hr.employee.created', employee.id);
        return employee;
      });
      return dated(row);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new HttpException('DUPLICATE_ID', 409);
      throw err;
    }
  }
  async list({ q, page, limit, sort, order }: EmployeeQuery): Promise<Paginated<EmployeeSummary>> {
    const where: Prisma.EmployeeWhereInput = textSearch(q) ?? {};
    const [total, rows] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: summary,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ [sort === 'name' ? 'fullName' : 'startDate']: order }, { id: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map((row) => ({ ...row, startDate: iso(row.startDate) })),
    };
  }

  /** Name or code search (`textSearch`); an empty search lists every employee. */
  async lookup({
    q,
    page,
    limit,
  }: {
    q?: string;
    page: number;
    limit: number;
  }): Promise<Paginated<PayrollEmployeeOption>> {
    const where: Prisma.EmployeeWhereInput = textSearch(q) ?? {};
    const [total, data] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: option,
          take: limit,
          skip: (page - 1) * limit,
          // By the code's number: as text, EMP-10000 would come before EMP-1001.
          orderBy: [{ codeNumber: 'asc' }, { code: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data,
    };
  }

  async search(input: EmployeeSearch): Promise<Paginated<EmployeeCard>> {
    const { page, limit } = input;
    const today = cairoDay();
    const where = searchWhere(input, today);
    const [total, rows] = await this.db.$transaction(
      [
        this.db.employee.count({ where }),
        this.db.employee.findMany({
          where,
          select: { ...summary, code: true, nationalId: true },
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.map(({ nationalId, ...row }) => ({
        ...row,
        idSuffix: nationalId.slice(-4),
        startDate: iso(row.startDate),
        status: startState(row.startDate, today),
      })),
    };
  }
  async profile(id: string): Promise<EmployeeProfile> {
    const [found, createdAt] = await Promise.all([
      this.db.employee.findUnique({
        where: { id },
        select: { ...details, creator: { select: { displayName: true } } },
      }),
      firstAuditAt(this.db, 'hr.employee.created', id),
    ]);
    if (!found) throw new HttpException('NOT_FOUND', 404);
    const { creator, ...row } = found;
    const today = cairoDay();
    return {
      ...dated(row),
      createdBy: creator.displayName,
      createdAt: createdAt?.toISOString() ?? null,
      age: ageOn(row.birthDate, today),
      status: startState(row.startDate, today),
    };
  }
}
