import { HttpException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { audit, type TenantActor } from '../audit';

const company = { select: { id: true, nameEn: true, nameAr: true } } as const;
const sessionUser = {
  id: true,
  displayName: true,
  permissions: true,
  isSuperAdmin: true,
  mustChangePassword: true,
  tenant: company,
} as const;

interface SessionData {
  accessHash: string;
  refreshHash: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}
@Injectable()
export class AuthRepository {
  constructor(private readonly db: DatabaseService) {}
  findUser(email: string) {
    return this.db.user.findUnique({
      where: { email },
      select: { ...sessionUser, isActive: true, passwordHash: true },
    });
  }
  /**
   * Signs a user in, unless the password that was checked is no longer theirs or they were
   * deactivated meanwhile. Writing the hash back takes the user's row, so this and a change that
   * ends their sessions run one after the other: either it is refused here, or that ends it.
   */
  create(actor: TenantActor, row: SessionData, checked: string) {
    return this.db.$transaction(async (tx) => {
      const { tenantId, userId } = actor;
      const { count } = await tx.user.updateMany({
        where: { id: userId, passwordHash: checked, isActive: true },
        data: { passwordHash: checked },
      });
      if (!count) return false;
      const session = await tx.session.create({ data: { ...row, tenantId, userId } });
      await audit(tx, actor, 'auth.session.created', session.id);
      return true;
    });
  }
  findSession(accessHash: string) {
    return this.db.session.findUnique({
      where: { accessHash, accessExpiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { id: true, tenant: company, user: { select: sessionUser } },
    });
  }
  /** Renews a session silently: no audit row, or renewals would bury the real entries (§1). */
  rotate(refreshHash: string, row: SessionData) {
    return this.db.$transaction(async (tx) => {
      // Match the old hash in the write so concurrent refreshes have just one winner.
      const result = await tx.session.updateMany({
        where: { refreshHash, refreshExpiresAt: { gt: new Date() }, user: { isActive: true } },
        data: row,
      });
      if (!result.count) return null;
      return tx.session.findUniqueOrThrow({
        where: { accessHash: row.accessHash },
        select: { tenant: company, user: { select: sessionUser } },
      });
    });
  }
  /** Points the user's session at another company, recorded in that company's history. */
  enterCompany(userId: string, sessionId: string, companyId: string) {
    return this.db.$transaction(async (tx) => {
      // Takes the user's row, so a demotion under way either refuses this or takes them back after.
      const { count: admins } = await tx.user.updateMany({
        where: { id: userId, isSuperAdmin: true, isActive: true },
        data: { isSuperAdmin: true },
      });
      if (!admins) throw new HttpException('FORBIDDEN', 403);
      const found = await tx.tenant.findUnique({ where: { id: companyId }, ...company });
      if (!found) throw new HttpException('NOT_FOUND', 404);
      const { count } = await tx.session.updateMany({
        where: { id: sessionId, userId },
        data: { tenantId: companyId },
      });
      // Signed out in the meantime.
      if (!count) throw new HttpException('SESSION_REQUIRED', 401);
      await audit(tx, { tenantId: companyId, userId }, 'auth.company.entered', sessionId);
      return found;
    });
  }
  /** The user's password hash and own company. */
  own(userId: string) {
    return this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true, tenantId: true },
    });
  }
  /**
   * Replaces the password that was checked, and ends the user's other sessions. False when it is
   * no longer that one: a super admin reset it, or another tab changed it first.
   */
  changePassword(actor: TenantActor, sessionId: string, checked: string, passwordHash: string) {
    const { userId } = actor;
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: userId, passwordHash: checked, isActive: true },
        data: { passwordHash, mustChangePassword: false },
      });
      if (!count) return false;
      await tx.session.deleteMany({ where: { userId, id: { not: sessionId } } });
      await audit(tx, actor, 'auth.password.changed', userId);
      return true;
    });
  }
  revoke(accessHash?: string, refreshHash?: string) {
    return this.db.$transaction(async (tx) => {
      const select = {
        id: true,
        tenantId: true,
        userId: true,
        user: { select: { tenantId: true, isSuperAdmin: true } },
      } as const;
      // Prefer the live refresh session. Never revoke two rows for mismatched cookies.
      const now = new Date();
      const refreshSession = refreshHash
        ? await tx.session.findUnique({
            where: { refreshHash, refreshExpiresAt: { gt: now } },
            select,
          })
        : null;
      const session =
        refreshSession ??
        (accessHash
          ? await tx.session.findUnique({
              where: { accessHash, accessExpiresAt: { gt: now } },
              select,
            })
          : null);
      if (!session) return;
      // The row ID survives rotation. Only the winning delete emits an audit entry.
      const result = await tx.session.deleteMany({ where: { id: session.id } });
      if (!result.count) return;
      // As everywhere: only a super admin is in the company the session names (§5).
      const { userId, user } = session;
      const { tenantId } = user.isSuperAdmin ? session : user;
      await audit(tx, { tenantId, userId }, 'auth.session.revoked', session.id);
    });
  }
  /** Sessions whose refresh has expired can never be used again. */
  purgeExpired() {
    return this.db.session.deleteMany({ where: { refreshExpiresAt: { lte: new Date() } } });
  }
}
