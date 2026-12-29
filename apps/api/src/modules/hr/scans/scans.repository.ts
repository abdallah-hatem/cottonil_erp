import { HttpException, Injectable } from '@nestjs/common';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';

@Injectable()
export class ScansRepository {
  constructor(private readonly db: DatabaseService) {}
  registerScan(actor: TenantActor, kind: string) {
    const { tenantId, userId } = actor;
    return this.db.$transaction(async (tx) => {
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const { id } = await tx.scan.create({
        data: { tenantId, userId, kind, expiresAt },
        select: { id: true },
      });
      await audit(tx, actor, 'hr.scan.created', id);
      return { scanId: id, kind, expiresAt };
    });
  }

  /** A scan belongs to its creator: anyone else's, in any tenant, is not found. */
  discardScan(actor: TenantActor, id: string) {
    const { tenantId, userId } = actor;
    return this.db.$transaction(async (tx) => {
      const scan = await tx.scan.findUnique({
        where: { id },
        select: { tenantId: true, userId: true },
      });
      if (scan && (scan.tenantId !== tenantId || scan.userId !== userId))
        throw new HttpException('NOT_FOUND', 404);
      const { count } = await tx.scan.deleteMany({ where: { id, tenantId, userId } });
      if (count) await audit(tx, actor, 'hr.scan.removed', id);
      return { removed: true };
    });
  }

  purgeExpired() {
    return this.db.scan.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  }
}
