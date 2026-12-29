import { PrismaClient } from '@prisma/client';
import { normalizeEmail } from '../src/core/auth/rate-limit';
import { auditEdit } from '../src/core/audit';

/*
 * Makes an existing, active user a super admin (§5): `pnpm --filter api super-admin <email>`. For an
 * installation's first one, since only a super admin can make another on screen.
 */
const db = new PrismaClient();
async function grant() {
  const email = normalizeEmail(process.argv[2] ?? '');
  if (!email) throw Error('Usage: pnpm --filter api super-admin <email>');
  await db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { email, isActive: true },
      select: { id: true, tenantId: true, isSuperAdmin: true },
    });
    if (!user) throw Error('No active user has this email');
    if (user.isSuperAdmin) return;
    await tx.user.update({ where: { id: user.id }, data: { isSuperAdmin: true } });
    const actor = { tenantId: user.tenantId, userId: user.id };
    const change = [{ superAdmin: false }, { superAdmin: true }] as const;
    await auditEdit(tx, actor, 'admin.user.updated', user.id, ...change);
  });
  console.log('Super admin access is on for this user');
}
grant()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
