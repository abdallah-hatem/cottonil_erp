import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { audit } from '../audit';
const publicUser = { id: true, tenantId: true, displayName: true, permissions: true } as const;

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
      select: { ...publicUser, passwordHash: true },
    });
  }
  create(actor: { tenantId: string; userId: string }, row: SessionData) {
    return this.db.$transaction(async (tx) => {
      const { tenantId, userId } = actor;
      const session = await tx.session.create({ data: { ...row, tenantId, userId } });
      await audit(tx, actor, 'auth.session.created', session.id);
    });
  }
  findSession(accessHash: string) {
    return this.db.session.findUnique({
      where: { accessHash, accessExpiresAt: { gt: new Date() } },
      select: { id: true, user: { select: publicUser } },
    });
  }
  /** Renews a session silently: no audit row, or renewals would bury the real entries (§1). */
  rotate(refreshHash: string, row: SessionData) {
    return this.db.$transaction(async (tx) => {
      // Match the old hash in the write so concurrent refreshes have just one winner.
      const result = await tx.session.updateMany({
        where: { refreshHash, refreshExpiresAt: { gt: new Date() } },
        data: row,
      });
      if (!result.count) return null;
      const session = await tx.session.findUniqueOrThrow({
        where: { accessHash: row.accessHash },
        select: { user: { select: publicUser } },
      });
      return session.user;
    });
  }
  revoke(accessHash?: string, refreshHash?: string) {
    return this.db.$transaction(async (tx) => {
      const select = { id: true, tenantId: true, userId: true };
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
      if (result.count) await audit(tx, session, 'auth.session.revoked', session.id);
    });
  }
  /** Sessions whose refresh has expired can never be used again. */
  purgeExpired() {
    return this.db.session.deleteMany({ where: { refreshExpiresAt: { lte: new Date() } } });
  }
}
