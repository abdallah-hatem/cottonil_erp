import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Company, CompanyInput, Paginated } from '@cottonil/shared';
import { changes, nameKey, nameSearch, nameTaken } from '../../common/utils/names.pure';
import { DatabaseService } from '../../database/database.service';
import { audit, auditEdit } from '../audit';

const select = {
  id: true,
  name: true,
  _count: { select: { users: { where: { isActive: true } } } },
} as const;
type Row = Prisma.TenantGetPayload<{ select: typeof select }>;
const toCompany = ({ _count, ...company }: Row): Company => ({ ...company, users: _count.users });

/** The companies (§5). Names are unique after the search fold, by the database's index. */
@Injectable()
export class CompaniesRepository {
  constructor(private readonly db: DatabaseService) {}

  async page({
    page,
    limit,
    q,
  }: {
    page: number;
    limit: number;
    q?: string;
  }): Promise<Paginated<Company>> {
    const where: Prisma.TenantWhereInput = { ...nameSearch(q) };
    const [total, rows] = await this.db.$transaction(
      [
        this.db.tenant.count({ where }),
        this.db.tenant.findMany({
          where,
          select,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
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
      data: rows.map(toCompany),
    };
  }

  create(userId: string, { name }: CompanyInput): Promise<Company> {
    nameKey(name);
    return this.named(async (tx) => {
      const row = await tx.tenant.create({ data: { name }, select });
      await audit(tx, { tenantId: row.id, userId }, 'admin.company.created', row.id);
      return toCompany(row);
    });
  }

  update(userId: string, id: string, input: Partial<CompanyInput>): Promise<Company> {
    nameKey(input.name);
    return this.named(async (tx) => {
      const before = await tx.tenant.findUnique({ where: { id }, select });
      if (!before) throw new HttpException('NOT_FOUND', 404);
      if (!changes<CompanyInput>(before, input)) return toCompany(before);
      const { name } = input;
      const after = await tx.tenant.update({ where: { id }, data: { name }, select });
      await auditEdit(
        tx,
        { tenantId: id, userId },
        'admin.company.updated',
        id,
        { name: before.name },
        { name: after.name },
      );
      return toCompany(after);
    });
  }

  /** A transaction whose clash on a company's name answers 409. */
  private async named<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(work);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw nameTaken('COMPANY');
      throw err;
    }
  }
}
