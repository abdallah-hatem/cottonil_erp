import { auditChanges, type AuditedRecord } from './audit-changes';

const item = { nameEn: 'Sewing', nameAr: 'الخياطة', sortOrder: 1, isActive: true };

test('only the fields that changed are kept, each with its old and new value', () => {
  expect(auditChanges(item, { ...item })).toEqual([]);
  expect(auditChanges(item, { ...item, nameEn: 'Sewing line', isActive: false })).toEqual([
    { field: 'nameEn', before: 'Sewing', after: 'Sewing line' },
    { field: 'isActive', before: true, after: false },
  ]);
  expect(auditChanges({ ...item, defaultAmount: null }, { ...item, defaultAmount: 30000 })).toEqual(
    [{ field: 'defaultAmount', before: null, after: 30000 }],
  );
});

test('employee identity fields cannot be passed, and are dropped if a cast gets past the type', () => {
  // @ts-expect-error a national ID is not an audited field
  const id: AuditedRecord = { ...item, nationalId: '00000000000001' };
  // @ts-expect-error nor is a birth date
  const birth: AuditedRecord = { ...item, birthDate: '1990-01-01' };
  // @ts-expect-error nor is a password hash
  const secret: AuditedRecord = { ...item, passwordHash: 'x' };
  for (const after of [id, birth, secret]) expect(auditChanges(item, after)).toEqual([]);
});
