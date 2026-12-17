import { PrismaClient } from '@prisma/client';
import type { Permission } from '@cottonil/shared';
import { hash } from 'bcryptjs';
import { audit } from '../src/core/audit';
const db = new PrismaClient();
async function seed() {
  const password = process.env.DEMO_PASSWORD;
  if (
    !password ||
    password.length < 16 ||
    password.startsWith('replace_') ||
    process.env.NODE_ENV === 'production'
  )
    throw Error('Local demo password required');
  const passwordHash = await hash(password, 12);
  const accounts: { email: string; displayName: string; permissions: Permission[] }[] = [
    { email: 'hr@cottonil.example', displayName: 'HR Demo', permissions: ['hr', 'payroll'] },
    { email: 'payroll@cottonil.example', displayName: 'Payroll Demo', permissions: ['payroll'] },
    { email: 'hronly@cottonil.example', displayName: 'HR Only Demo', permissions: ['hr'] },
    { email: 'nogrant@cottonil.example', displayName: 'No Access Demo', permissions: [] },
  ];
  for (const { email, displayName, permissions } of accounts)
    await db.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email } })) return;
      const user = await tx.user.create({
        data: { email, passwordHash, displayName, permissions },
      });
      await audit(tx, user.id, 'demo.user.created', user.id);
    });
}
seed().finally(() => db.$disconnect());
