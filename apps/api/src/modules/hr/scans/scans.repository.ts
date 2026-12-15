import { HttpException } from '@nestjs/common';
import { audit } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';

export function registerScan(db: DatabaseService, userId: string, kind: string) {
  return db.$transaction(async (tx) => {
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const { id } = await tx.scan.create({
      data: { userId, kind, expiresAt },
      select: { id: true },
    });
    await audit(tx, userId, 'hr.scan.created', id);
    return { scanId: id, kind, expiresAt };
  });
}

export function discardScan(db: DatabaseService, userId: string, id: string) {
  return db.$transaction(async (tx) => {
    const scan = await tx.scan.findUnique({ where: { id }, select: { userId: true } });
    if (scan && scan.userId !== userId) throw new HttpException('NOT_FOUND', 404);
    const { count } = await tx.scan.deleteMany({ where: { id, userId } });
    if (count) await audit(tx, userId, 'hr.scan.removed', id);
    return { removed: true };
  });
}

export function purgeExpired(db: DatabaseService) {
  return db.scan.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}
