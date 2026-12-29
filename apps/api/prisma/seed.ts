import { PrismaClient } from '@prisma/client';
import { searchKey, type Grant } from '@cottonil/shared';
import { hash } from 'bcryptjs';
import { audit } from '../src/core/audit';
const db = new PrismaClient();
/** The default tenant, created by migration 202612290001_multi_tenant with this id. */
const tenantId = '00000000-0000-4000-8000-000000000001';
async function seed() {
  const password = process.env.DEMO_PASSWORD;
  if (
    !password ||
    password.length < 16 ||
    password.startsWith('replace_') ||
    process.env.NODE_ENV === 'production'
  )
    throw Error('Local demo password required');
  await db.tenant.upsert({
    where: { id: tenantId },
    create: { id: tenantId, nameEn: 'Cottonil', nameAr: 'قطونيل' },
    update: {},
  });
  const passwordHash = await hash(password, 12);
  const accounts: {
    email: string;
    displayName: string;
    permissions: Grant[];
    isSuperAdmin?: boolean;
  }[] = [
    {
      email: 'hr@cottonil.example',
      displayName: 'HR Demo',
      permissions: ['hr', 'payroll', 'accounting'],
    },
    {
      email: 'accounting@cottonil.example',
      displayName: 'Accounting Demo',
      permissions: ['accounting'],
    },
    { email: 'payroll@cottonil.example', displayName: 'Payroll Demo', permissions: ['payroll'] },
    { email: 'hronly@cottonil.example', displayName: 'HR Only Demo', permissions: ['hr'] },
    { email: 'nogrant@cottonil.example', displayName: 'No Access Demo', permissions: [] },
    // Every company with one sign-in (§5).
    {
      email: 'admin@cottonil.example',
      displayName: 'Super Admin Demo',
      permissions: [],
      isSuperAdmin: true,
    },
  ];
  for (const { email, displayName, permissions, isSuperAdmin } of accounts)
    await db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        select: { permissions: true },
      });
      if (existing) {
        // A rerun adds a grant this seed introduced since (accounting), never removes one.
        const missing = permissions.filter((p) => !existing.permissions.includes(p));
        if (missing.length)
          await tx.user.update({
            where: { email },
            data: { permissions: [...existing.permissions, ...missing] },
          });
        return;
      }
      const user = await tx.user.create({
        data: { tenantId, email, passwordHash, displayName, permissions, isSuperAdmin },
      });
      await audit(tx, { tenantId, userId: user.id }, 'demo.user.created', user.id);
    });
  // HR's departments (§4), in this order. A department whose English name (folded) is already
  // there is left as it is, so a rerun or a rename made in the app is kept.
  const departments = [
    ['Sewing', 'الخياطة'],
    ['Cutting', 'القص'],
    ['Quality', 'الجودة'],
    ['Embroidery', 'التطريز'],
    ['Packing', 'التعبئة'],
    ['Warehouse', 'المخزن'],
  ] as const;
  const hr = await db.user.findUniqueOrThrow({ where: { email: 'hr@cottonil.example' } });
  const hrActor = { tenantId: hr.tenantId, userId: hr.id };
  for (const [index, [nameEn, nameAr]] of departments.entries())
    await db.$transaction(async (tx) => {
      const taken = await tx.department.findFirst({
        where: {
          tenantId: hr.tenantId,
          OR: [{ foldEn: searchKey(nameEn) }, { foldAr: searchKey(nameAr) }],
        },
        select: { id: true },
      });
      if (taken) return;
      const { id } = await tx.department.create({
        data: { tenantId: hr.tenantId, nameEn, nameAr, sortOrder: index + 1 },
        select: { id: true },
      });
      await audit(tx, hrActor, 'hr.department.created', id);
    });
  // Payroll's pay addition and deduction types (§4), in this order across both kinds. Kept like the
  // departments: a type whose English or Arabic name (folded) its kind already has is left as it
  // is. Transport allowance and Lateness reproduce the §3 worked example (300.00 + 200.00 of
  // overtime − 125.50 on 8,000.00 = 8,374.50).
  const payItemTypes = [
    ['ADDITION', 'Transport allowance', 'بدل انتقال', 30000],
    ['ADDITION', 'Overtime', 'عمل إضافي', null],
    ['ADDITION', 'Bonus', 'مكافأة', null],
    ['DEDUCTION', 'Lateness', 'تأخير', 12550],
    ['DEDUCTION', 'Absence', 'غياب', null],
    ['DEDUCTION', 'Advance repayment', 'سداد سلفة', null],
  ] as const;
  const payroll = await db.user.findUniqueOrThrow({
    where: { email: 'payroll@cottonil.example' },
  });
  for (const [index, [kind, nameEn, nameAr, amount]] of payItemTypes.entries())
    await db.$transaction(async (tx) => {
      const taken = await tx.payItemType.findFirst({
        where: {
          tenantId: payroll.tenantId,
          kind,
          OR: [{ foldEn: searchKey(nameEn) }, { foldAr: searchKey(nameAr) }],
        },
        select: { id: true },
      });
      if (taken) return;
      const { id } = await tx.payItemType.create({
        data: {
          tenantId: payroll.tenantId,
          kind,
          nameEn,
          nameAr,
          defaultAmount: amount === null ? null : BigInt(amount),
          sortOrder: index + 1,
        },
        select: { id: true },
      });
      await audit(
        tx,
        { tenantId: payroll.tenantId, userId: payroll.id },
        'payroll.item_type.created',
        id,
      );
    });
  // Employee levels: names only (owner, 2026-12-30). Each follows the company rules until HR gives
  // it its own; violations and incentive rules are HR's to add. A level already there (by either
  // name) is left as it is.
  const levels = [
    ['Worker', 'عامل'],
    ['Skilled worker', 'عامل ماهر'],
    ['Supervisor', 'مشرف'],
    ['Management', 'الإدارة'],
  ] as const;
  for (const [index, [nameEn, nameAr]] of levels.entries())
    await db.$transaction(async (tx) => {
      const taken = await tx.employeeLevel.findFirst({
        where: {
          tenantId: hr.tenantId,
          OR: [{ foldEn: searchKey(nameEn) }, { foldAr: searchKey(nameAr) }],
        },
        select: { id: true },
      });
      if (taken) return;
      const { id } = await tx.employeeLevel.create({
        data: { tenantId: hr.tenantId, nameEn, nameAr, sortOrder: index + 1 },
        select: { id: true },
      });
      await audit(tx, hrActor, 'hr.level.created', id);
    });
  // A second company (§5), so switching has somewhere to go. Left as it is once it exists.
  await db.$transaction(async (tx) => {
    const foldEn = searchKey('Cottonil Two');
    if (await tx.tenant.findUnique({ where: { foldEn }, select: { id: true } })) return;
    const admin = await tx.user.findUniqueOrThrow({ where: { email: 'admin@cottonil.example' } });
    const two = await tx.tenant.create({ data: { nameEn: 'Cottonil Two', nameAr: 'قطونيل تو' } });
    const actor = { tenantId: two.id, userId: admin.id };
    await audit(tx, actor, 'admin.company.created', two.id);
    const knitting = await tx.department.create({
      data: { tenantId: two.id, nameEn: 'Knitting', nameAr: 'التريكو', sortOrder: 1 },
    });
    await audit(tx, actor, 'hr.department.created', knitting.id);
  });
}
seed().finally(() => db.$disconnect());
