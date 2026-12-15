import { PrismaClient } from '@prisma/client';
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
  await db.$transaction(async (tx) => {
    const email = 'hr@cottonil.example';
    if (await tx.user.findUnique({ where: { email } })) return;
    const user = await tx.user.create({
      data: { email, passwordHash, displayName: 'HR Demo', permissions: ['hr', 'payroll'] },
    });
    await audit(tx, user.id, 'demo.user.created', user.id);
  });
}
seed().finally(() => db.$disconnect());
