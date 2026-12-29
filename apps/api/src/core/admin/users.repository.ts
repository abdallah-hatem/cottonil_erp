import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  grants,
  searchTerms,
  type Paginated,
  type UserAccount,
  type UserInput,
  type UserUpdate,
} from '@cottonil/shared';
import { changes, literal } from '../../common/utils/names.pure';
import { DatabaseService } from '../../database/database.service';
import { audit, auditEdit } from '../audit';

const select = {
  id: true,
  email: true,
  displayName: true,
  permissions: true,
  isSuperAdmin: true,
  isActive: true,
  mustChangePassword: true,
  tenant: { select: { id: true, nameEn: true, nameAr: true } },
} as const;
type Row = Prisma.UserGetPayload<{ select: typeof select }>;
const toAccount = ({ tenant, isSuperAdmin, permissions, ...row }: Row): UserAccount => ({
  ...row,
  company: tenant,
  permissions: grants.filter((grant) => permissions.includes(grant)),
  superAdmin: isSuperAdmin,
});
/** A user's access as the history keeps it: never their name or email. */
const access = ({ permissions, superAdmin, isActive }: UserAccount) => ({
  hr: permissions.includes('hr'),
  payroll: permissions.includes('payroll'),
  accounting: permissions.includes('accounting'),
  superAdmin,
  isActive,
});

/** The users of every company (§5). Each entry in the history belongs to the user's own company. */
@Injectable()
export class UsersRepository {
  constructor(private readonly db: DatabaseService) {}

  /** By name (every typed word, folded like every search) or part of the email. */
  async page({
    page,
    limit,
    q,
    companyId,
  }: {
    page: number;
    limit: number;
    q?: string;
    companyId?: string;
  }): Promise<Paginated<UserAccount>> {
    const terms = searchTerms(q);
    const where: Prisma.UserWhereInput = {
      tenantId: companyId,
      ...(terms && {
        OR: [
          { AND: terms.words.map((word) => ({ foldName: { contains: literal(word) } })) },
          { email: { contains: literal(q!.toLowerCase()) } },
        ],
      }),
    };
    const [total, rows] = await this.db.$transaction(
      [
        this.db.user.count({ where }),
        this.db.user.findMany({
          where,
          select,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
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
      data: rows.map(toAccount),
    };
  }

  async create(
    actorId: string,
    { companyId, superAdmin, email, displayName, permissions }: Omit<UserInput, 'password'>,
    passwordHash: string,
  ): Promise<UserAccount> {
    try {
      return await this.write(actorId, async (tx) => {
        const company = await tx.tenant.findUnique({
          where: { id: companyId },
          select: { id: true },
        });
        if (!company) throw new HttpException('COMPANY_NOT_FOUND', 400);
        const user = toAccount(
          await tx.user.create({
            data: {
              tenantId: companyId,
              email,
              displayName,
              permissions,
              isSuperAdmin: superAdmin,
              passwordHash,
              mustChangePassword: true,
            },
            select,
          }),
        );
        const actor = { tenantId: companyId, userId: actorId };
        await auditEdit(tx, actor, 'admin.user.created', user.id, {}, access(user));
        return user;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new HttpException('EMAIL_TAKEN', 409);
      throw err;
    }
  }

  /** A save that changes nothing writes nothing. Deactivating signs the user out everywhere. */
  update(actorId: string, id: string, input: UserUpdate): Promise<UserAccount> {
    return this.write(actorId, async (tx) => {
      const before = await this.find(tx, id);
      const { displayName, superAdmin, isActive } = input;
      const permissions = input.permissions && grants.filter((g) => input.permissions!.includes(g));
      const sameGrants = !permissions || permissions.join() === before.permissions.join();
      if (sameGrants && !changes<UserUpdate>(before, { displayName, superAdmin, isActive }))
        return before;
      const after = toAccount(
        await tx.user.update({
          where: { id },
          data: { displayName, permissions, isSuperAdmin: superAdmin, isActive },
          select,
        }),
      );
      if (!after.isActive) await tx.session.deleteMany({ where: { userId: id } });
      // Out of the company they were working in for good, even if they are made one again.
      if (before.superAdmin && !after.superAdmin)
        await tx.session.updateMany({
          where: { userId: id },
          data: { tenantId: after.company.id },
        });
      const actor = { tenantId: after.company.id, userId: actorId };
      await auditEdit(tx, actor, 'admin.user.updated', id, access(before), access(after));
      return after;
    });
  }

  /** A temporary password: the user is signed out everywhere and chooses their own next. */
  resetPassword(actorId: string, id: string, passwordHash: string): Promise<UserAccount> {
    return this.write(actorId, async (tx) => {
      await this.find(tx, id);
      const user = toAccount(
        await tx.user.update({
          where: { id },
          data: { passwordHash, mustChangePassword: true },
          select,
        }),
      );
      await tx.session.deleteMany({ where: { userId: id } });
      const actor = { tenantId: user.company.id, userId: actorId };
      await audit(tx, actor, 'admin.user.password_reset', id);
      return user;
    });
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<UserAccount> {
    const row = await tx.user.findUnique({ where: { id }, select });
    if (!row) throw new HttpException('NOT_FOUND', 404);
    return toAccount(row);
  }

  /**
   * One change to users at a time, by someone who is still a super admin when their turn comes. Two
   * super admins ending each other's access at once would otherwise leave none.
   */
  private write<T>(
    actorId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('admin:users',0))`;
      const actor = await tx.user.findUnique({
        where: { id: actorId, isSuperAdmin: true, isActive: true },
        select: { id: true },
      });
      if (!actor) throw new HttpException('FORBIDDEN', 403);
      return work(tx);
    });
  }
}
