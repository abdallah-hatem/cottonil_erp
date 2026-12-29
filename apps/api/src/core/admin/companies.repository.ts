import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Company, CompanyInput, Paginated } from '@cottonil/shared';
import { changes, eitherName, nameKeys, nameTaken } from '../../common/utils/names.pure';
import { DatabaseService } from '../../database/database.service';
import { audit, auditEdit } from '../audit';

const select = {
  id: true,
  nameEn: true,
  nameAr: true,
  _count: { select: { users: { where: { isActive: true } } } },
} as const;
type Row = Prisma.TenantGetPayload<{ select: typeof select }>;
const toCompany = ({ _count, ...names }: Row): Company => ({ ...names, users: _count.users });

/** The companies (§5). Names are unique per language after the search fold, by the database's index. */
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
    const where: Prisma.TenantWhereInput = { ...eitherName(q) };
    const [total, rows] = await this.db.$transaction(
      [
        this.db.tenant.count({ where }),
        this.db.tenant.findMany({
          where,
          select,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ nameEn: 'asc' }, { id: 'asc' }],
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

  create(userId: string, { nameEn, nameAr }: CompanyInput): Promise<Company> {
    nameKeys({ nameEn, nameAr });
    return this.named(async (tx) => {
      const row = await tx.tenant.create({ data: { nameEn, nameAr }, select });
      await audit(tx, { tenantId: row.id, userId }, 'admin.company.created', row.id);
      return toCompany(row);
    });
  }

  update(userId: string, id: string, input: Partial<CompanyInput>): Promise<Company> {
    nameKeys(input);
    return this.named(async (tx) => {
      const before = await tx.tenant.findUnique({ where: { id }, select });
      if (!before) throw new HttpException('NOT_FOUND', 404);
      if (!changes<CompanyInput>(before, input)) return toCompany(before);
      const { nameEn, nameAr } = input;
      const after = await tx.tenant.update({ where: { id }, data: { nameEn, nameAr }, select });
      await auditEdit(
        tx,
        { tenantId: id, userId },
        'admin.company.updated',
        id,
        { nameEn: before.nameEn, nameAr: before.nameAr },
        { nameEn: after.nameEn, nameAr: after.nameAr },
      );
      return toCompany(after);
    });
  }

  /** A transaction whose clash on a company's name answers 409 with the language. */
  private async named<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(work);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = JSON.stringify(err.meta?.target ?? '');
        throw nameTaken('COMPANY', /fold_ar|foldAr/.test(target) ? 'ar' : 'en');
      }
      throw err;
    }
  }
}
