import {
  emptyHireDraft,
  hirePayloadSignature,
  nextIdempotencyKey,
  normalizeDigits,
  reconcileSuggestions,
  validateHireDraft,
  type ScanResult,
} from '@cottonil/shared';

function scan(
  kind: 'nationalId' | 'birthCertificate',
  id: string,
  fields: { fullName?: string | null; nationalId?: string | null; birthDate?: string | null },
): ScanResult {
  return {
    scanId: id,
    kind,
    expiresAt: '2026-12-16T22:00:00.000Z',
    fields: [
      { field: 'fullName', value: fields.fullName ?? null, needsReview: true },
      { field: 'nationalId', value: fields.nationalId ?? null, needsReview: true },
      { field: 'birthDate', value: fields.birthDate ?? null, needsReview: true },
    ],
  };
}

test('Scenario 1: dual scan matches Arabic-Indic and Western digits with zero conflicts', () => {
  const result = reconcileSuggestions(
    { values: emptyHireDraft, touched: {}, resolved: {} },
    {
      nationalId: scan('nationalId', '11111111-1111-4111-8111-111111111111', {
        fullName: 'Youssef Mahmoud Hassan',
        nationalId: '٢٩٨٠٥١٤٠١٠٠٤٢٧',
        birthDate: '1998-05-14',
      }),
      birthCertificate: scan('birthCertificate', '22222222-2222-4222-8222-222222222222', {
        fullName: 'Youssef Mahmoud Hassan',
        nationalId: '29805140100427',
        birthDate: '1998-05-14',
      }),
    },
  );
  expect(result.conflicts).toEqual({});
  expect(result.matched).toEqual({ fullName: true, nationalId: true, birthDate: true });
  expect(result.values.nationalId).toBe('29805140100427');
  expect(result.values.fullName).toBe('Youssef Mahmoud Hassan');
  expect(result.values.birthDate).toBe('1998-05-14');
});

test('Scenario 2: zero-scan draft requires all six fields and explicit confirmation', () => {
  const partial = {
    fullName: 'مريم طارق عبد الرحمن',
    nationalId: '٣٠١٠٨٢٢١٢٠١٩٨٤',
    birthDate: '2001-08-22',
    department: 'الجودة',
    jobTitle: 'مراقب جودة',
    startDate: '',
  };
  expect(validateHireDraft(partial, {}, false)).toEqual({
    valid: false,
    issues: ['startDate', 'confirmed'],
  });
  const complete = { ...partial, startDate: '2026-12-21' };
  expect(validateHireDraft(complete, {}, false)).toEqual({
    valid: false,
    issues: ['confirmed'],
  });
  expect(validateHireDraft(complete, {}, true)).toEqual({
    valid: true,
    issues: [],
  });
  expect(normalizeDigits(complete.nationalId)).toBe('30108221201984');
});

test('Scenario 3: cross-document conflicts flag both sources and block submit until resolved', () => {
  const scans = {
    nationalId: scan('nationalId', '11111111-1111-4111-8111-111111111111', {
      fullName: 'Karim Adel Mansour',
      nationalId: '29511030102315',
      birthDate: '1995-11-03',
    }),
    birthCertificate: scan('birthCertificate', '22222222-2222-4222-8222-222222222222', {
      fullName: 'Karim Adel El-Mansour',
      nationalId: '29511030102315',
      birthDate: '1995-11-08',
    }),
  };
  const unresolved = reconcileSuggestions(
    { values: emptyHireDraft, touched: {}, resolved: {} },
    scans,
  );
  expect(unresolved.matched.nationalId).toBe(true);
  expect(unresolved.conflicts.fullName).toEqual({
    field: 'fullName',
    nationalIdValue: 'Karim Adel Mansour',
    birthCertificateValue: 'Karim Adel El-Mansour',
    resolved: false,
  });
  expect(unresolved.conflicts.birthDate?.resolved).toBe(false);
  expect(
    validateHireDraft(
      {
        ...unresolved.values,
        fullName: 'Karim Adel Mansour',
        birthDate: '1995-11-03',
        department: 'Sewing',
        jobTitle: 'Line Supervisor',
        startDate: '2027-01-02',
      },
      unresolved.conflicts,
      true,
    ).issues,
  ).toContain('conflicts');

  const resolved = reconcileSuggestions(
    {
      values: {
        ...unresolved.values,
        fullName: 'Karim Adel Mansour',
        birthDate: '1995-11-03',
      },
      touched: {},
      resolved: { fullName: true, birthDate: true },
    },
    scans,
  );
  expect(resolved.conflicts.fullName?.resolved).toBe(true);
  expect(resolved.conflicts.birthDate?.resolved).toBe(true);
  expect(
    validateHireDraft(
      {
        ...resolved.values,
        department: 'Sewing',
        jobTitle: 'Line Supervisor',
        startDate: '2027-01-02',
      },
      resolved.conflicts,
      true,
    ).valid,
  ).toBe(true);
});

test('Scenario 4: birth certificate with null nationalId never autofills nationalId', () => {
  const result = reconcileSuggestions(
    { values: emptyHireDraft, touched: {}, resolved: {} },
    {
      birthCertificate: scan('birthCertificate', '22222222-2222-4222-8222-222222222222', {
        fullName: 'أحمد سامي إبراهيم',
        nationalId: null,
        birthDate: '2002-04-11',
      }),
    },
  );
  expect(result.values.fullName).toBe('أحمد سامي إبراهيم');
  expect(result.values.birthDate).toBe('2002-04-11');
  expect(result.values.nationalId).toBe('');
});

test('Scenario 5: rescan preserves manually edited fullName while updating untouched birthDate', () => {
  const afterManualEdit = {
    values: {
      ...emptyHireDraft,
      fullName: 'Nourhan Khaled Fathy Mohamed',
      nationalId: '29907190101126',
      birthDate: '1999-07-19',
    },
    touched: { fullName: true },
    resolved: {},
  };
  const rescanned = reconcileSuggestions(afterManualEdit, {
    nationalId: scan('nationalId', '33333333-3333-4333-8333-333333333333', {
      fullName: 'Nourhan Khaled Fathi',
      nationalId: '29907190101126',
      birthDate: '1999-07-20',
    }),
  });
  expect(rescanned.values.fullName).toBe('Nourhan Khaled Fathy Mohamed');
  expect(rescanned.values.birthDate).toBe('1999-07-20');
});

test('Scenarios 7 & 8: nextIdempotencyKey reuses key on identical payload and rotates after edits', () => {
  let seq = 0;
  const gen = () => `00000000-0000-4000-8000-00000000000${++seq}`;
  const draft = {
    fullName: 'Hossam El-Din Wagdy',
    nationalId: '29701010109999',
    birthDate: '1997-01-01',
    department: 'Maintenance',
    jobTitle: 'Technician',
    startDate: '2026-12-23',
  };
  const sig1 = hirePayloadSignature(draft, ['11111111-1111-4111-8111-111111111111']);
  const first = nextIdempotencyKey(null, null, sig1, gen);
  const retry = nextIdempotencyKey(first.key, first.signature, sig1, gen);
  expect(retry.key).toBe(first.key);

  const editedSig = hirePayloadSignature(
    { ...draft, nationalId: '29701010109998' },
    ['11111111-1111-4111-8111-111111111111'],
  );
  const second = nextIdempotencyKey(first.key, first.signature, editedSig, gen);
  expect(second.key).not.toBe(first.key);

  const scanClearedSig = hirePayloadSignature({ ...draft, nationalId: '29701010109998' }, []);
  const third = nextIdempotencyKey(second.key, second.signature, scanClearedSig, gen);
  expect(third.key).not.toBe(second.key);
});
