import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { audit } from '../audit';
const publicUser = { id: true, displayName: true, permissions: true } as const;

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
  create(userId: string, row: SessionData) {
    return this.db.$transaction(async (tx) => {
      const session = await tx.session.create({ data: { ...row, userId } });
      await audit(tx, userId, 'auth.session.created', session.id);
    });
  }
  findSession(accessHash: string) {
    return this.db.session.findUnique({
      where: { accessHash, accessExpiresAt: { gt: new Date() } },
      select: { id: true, user: { select: publicUser } },
    });
  }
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
        select: { id: true, user: { select: publicUser } },
      });
      await audit(tx, session.user.id, 'auth.session.refreshed', session.id);
      return session.user;
    });
  }
  revoke(userId: string, sessionId: string) {
    return this.db.$transaction(async (tx) => {
      const result = await tx.session.deleteMany({ where: { id: sessionId, userId } });
      if (result.count) await audit(tx, userId, 'auth.session.revoked', sessionId);
    });
  }
}
