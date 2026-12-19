import {
  chooseConflictValue,
  conflictChoices,
  documentsInConflict,
  editField,
  emptyHireDraft,
  fieldsRead,
  hirePayloadSignature,
  nextIdempotencyKey,
  normalizeDigits,
  reconcileSuggestions,
  validateHireDraft,
  type ScanResult,
} from '@cottonil/shared';

// A department id from HR's list (§4); the draft holds the id, never typed text.
const DEPARTMENT = '5d1f6a52-3c2b-4e5f-9a1b-2c3d4e5f6a7b';

function scan(
  kind: ScanResult['kind'],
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
    departmentId: DEPARTMENT,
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
    values: [
      { kind: 'nationalId', value: 'Karim Adel Mansour' },
      { kind: 'birthCertificate', value: 'Karim Adel El-Mansour' },
    ],
    resolved: false,
  });
  expect(unresolved.conflicts.birthDate?.resolved).toBe(false);
  expect(
    validateHireDraft(
      {
        ...unresolved.values,
        fullName: 'Karim Adel Mansour',
        birthDate: '1995-11-03',
        departmentId: DEPARTMENT,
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
      resolved: {
        fullName: ['Karim Adel Mansour', 'Karim Adel El-Mansour'],
        birthDate: ['1995-11-03', '1995-11-08'],
      },
    },
    scans,
  );
  expect(resolved.conflicts.fullName?.resolved).toBe(true);
  expect(resolved.conflicts.birthDate?.resolved).toBe(true);
  expect(
    validateHireDraft(
      {
        ...resolved.values,
        departmentId: DEPARTMENT,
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
    departmentId: DEPARTMENT,
    jobTitle: 'Technician',
    startDate: '2026-12-23',
  };
  const sig1 = hirePayloadSignature(draft, ['11111111-1111-4111-8111-111111111111']);
  const first = nextIdempotencyKey(null, null, sig1, gen);
  const retry = nextIdempotencyKey(first.key, first.signature, sig1, gen);
  expect(retry.key).toBe(first.key);

  const editedSig = hirePayloadSignature({ ...draft, nationalId: '29701010109998' }, [
    '11111111-1111-4111-8111-111111111111',
  ]);
  const second = nextIdempotencyKey(first.key, first.signature, editedSig, gen);
  expect(second.key).not.toBe(first.key);

  const scanClearedSig = hirePayloadSignature({ ...draft, nationalId: '29701010109998' }, []);
  const third = nextIdempotencyKey(second.key, second.signature, scanClearedSig, gen);
  expect(third.key).not.toBe(second.key);
});

// Task 3 · ID card back. Synthetic IDs only; each passes the 14th-digit check.
const front = '29806170104513';
const back = '29806170104521';
const certificate = '29806170104530';
const blank = { values: emptyHireDraft, touched: {}, resolved: {} };
const backScan = (nationalId: string | null) =>
  scan('nationalIdBack', '44444444-4444-4444-8444-444444444444', { nationalId });
const frontScan = (nationalId: string | null) =>
  scan('nationalId', '11111111-1111-4111-8111-111111111111', {
    fullName: 'Laila Samir Fahmy',
    nationalId,
    birthDate: '1998-06-17',
  });
const certScan = (nationalId: string | null) =>
  scan('birthCertificate', '22222222-2222-4222-8222-222222222222', {
    fullName: 'Laila Samir Fahmy',
    nationalId,
    birthDate: '1998-06-17',
  });

test('front ID = back ID: matched, one value', () => {
  const result = reconcileSuggestions(blank, {
    nationalId: frontScan(front),
    nationalIdBack: backScan('٢٩٨٠٦١٧٠١٠٤٥١٣'),
  });
  expect(result.conflicts).toEqual({});
  expect(result.matched.nationalId).toBe(true);
  expect(result.values.nationalId).toBe(front);
  // The back reads no name or date, so those come from the front alone and are not "matched".
  expect(result.matched.fullName).toBeUndefined();
  expect(result.values.fullName).toBe('Laila Samir Fahmy');
});

test('front ID ≠ back ID: conflict listing both sides', () => {
  const result = reconcileSuggestions(blank, {
    nationalId: frontScan(front),
    nationalIdBack: backScan(back),
  });
  expect(result.conflicts.nationalId).toEqual({
    field: 'nationalId',
    values: [
      { kind: 'nationalId', value: front },
      { kind: 'nationalIdBack', value: back },
    ],
    resolved: false,
  });
  expect(result.values.nationalId).toBe('');
  expect(documentsInConflict(result.conflicts)).toEqual(['nationalId', 'nationalIdBack']);
});

test('front ≠ back ≠ certificate: one conflict, three entries', () => {
  const result = reconcileSuggestions(blank, {
    nationalId: frontScan(front),
    nationalIdBack: backScan(back),
    birthCertificate: certScan(certificate),
  });
  expect(Object.keys(result.conflicts)).toEqual(['nationalId']);
  expect(result.conflicts.nationalId?.values).toEqual([
    { kind: 'nationalId', value: front },
    { kind: 'nationalIdBack', value: back },
    { kind: 'birthCertificate', value: certificate },
  ]);
  expect(result.matched).toEqual({ fullName: true, birthDate: true });
});

test('two sources agree, one differs: conflict with one entry per source (3 entries, 2 distinct values)', () => {
  for (const [scans, odd] of [
    [{ nationalIdBack: backScan(front), birthCertificate: certScan(certificate) }, 2],
    [{ nationalIdBack: backScan(back), birthCertificate: certScan(front) }, 1],
  ] as const) {
    const result = reconcileSuggestions(blank, { nationalId: frontScan(front), ...scans });
    const values = result.conflicts.nationalId?.values ?? [];
    expect(values.map(({ kind }) => kind)).toEqual([
      'nationalId',
      'nationalIdBack',
      'birthCertificate',
    ]);
    expect(new Set(values.map(({ value }) => value)).size).toBe(2);
    expect(values[odd].value).not.toBe(front);
    expect(result.matched.nationalId).toBeUndefined();
  }
});

test('touched field: never overwritten by a back scan, and its conflict counts as resolved', () => {
  const scans = { nationalId: frontScan(front), nationalIdBack: backScan(back) };
  const conflict = reconcileSuggestions(blank, scans).conflicts.nationalId!;
  const typed = editField(blank, 'nationalId', '29806170104548', conflict);
  const result = reconcileSuggestions(typed, scans);
  expect(result.values.nationalId).toBe('29806170104548');
  expect(result.conflicts.nationalId?.resolved).toBe(true);
  // Typed before the sources disagreed: HR has not seen them, so the conflict stays open.
  const early = reconcileSuggestions(editField(blank, 'nationalId', '29806170104548'), scans);
  expect(early.values.nationalId).toBe('29806170104548');
  expect(early.conflicts.nationalId?.resolved).toBe(false);
  const agreeing = reconcileSuggestions(typed, {
    nationalId: frontScan(front),
    nationalIdBack: backScan(front),
  });
  expect(agreeing.values.nationalId).toBe('29806170104548');
});

test('a lone back scan fills the national ID only and reads 1 of its 1 field', () => {
  const only = backScan('٢٩٨٠٦١٧٠١٠٤٥٢١');
  const result = reconcileSuggestions(blank, { nationalIdBack: only });
  expect(result.values).toEqual({ ...emptyHireDraft, nationalId: back });
  expect(result.matched).toEqual({});
  expect(fieldsRead('nationalIdBack', only)).toBe(1);
  expect(fieldsRead('nationalIdBack', backScan(null))).toBe(0);
  expect(fieldsRead('nationalId', frontScan(null))).toBe(2);
});

test('a back scan that wrongly reports a name or date never fills or conflicts on them', () => {
  const noisy = scan('nationalIdBack', '44444444-4444-4444-8444-444444444444', {
    fullName: 'مو لا',
    nationalId: front,
    birthDate: '2000-01-01',
  });
  const result = reconcileSuggestions(blank, {
    nationalId: frontScan(front),
    nationalIdBack: noisy,
  });
  expect(result.conflicts).toEqual({});
  expect(result.values.fullName).toBe('Laila Samir Fahmy');
  expect(result.values.birthDate).toBe('1998-06-17');
});

test('choosing a source resolves the conflict, marks that source selected and unblocks submit', () => {
  const scans = {
    nationalId: frontScan(front),
    nationalIdBack: backScan(back),
    birthCertificate: certScan(front),
  };
  const before = reconcileSuggestions(blank, scans);
  const conflict = before.conflicts.nationalId!;
  expect(conflictChoices(conflict, '').every(({ selected }) => !selected)).toBe(true);
  const chosen = chooseConflictValue(
    { values: before.values, resolved: {} },
    conflict,
    '٢٩٨٠٦١٧٠١٠٤٥٢١',
  );
  expect(chosen.values.nationalId).toBe(back);
  const after = reconcileSuggestions({ ...chosen, touched: {} }, scans);
  expect(after.values.nationalId).toBe(back);
  expect(after.conflicts.nationalId?.resolved).toBe(true);
  expect(conflictChoices(after.conflicts.nationalId!, back)).toEqual([
    { kind: 'nationalId', value: front, selected: false },
    { kind: 'nationalIdBack', value: back, selected: true },
    { kind: 'birthCertificate', value: front, selected: false },
  ]);
  expect(documentsInConflict(after.conflicts)).toEqual([]);
  const draft = {
    ...after.values,
    departmentId: DEPARTMENT,
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, after.conflicts, true).valid).toBe(true);
  expect(validateHireDraft(draft, before.conflicts, true).issues).toContain('conflicts');
});

test('ID failing the check digit typed by HR: accepted (manual entry checks 14 digits only)', () => {
  const draft = {
    fullName: 'Laila Samir Fahmy',
    nationalId: '29806170104514',
    birthDate: '1998-06-17',
    departmentId: DEPARTMENT,
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, {}, true)).toEqual({ valid: true, issues: [] });
  expect(validateHireDraft({ ...draft, nationalId: '2980617010451' }, {}, true).issues).toEqual([
    'nationalId',
  ]);
});

test('a resolved conflict reopens when a later scan brings a value HR has not seen', () => {
  const twoSides = { nationalId: frontScan(front), nationalIdBack: backScan(back) };
  const conflict = reconcileSuggestions(blank, twoSides).conflicts.nationalId!;
  const chosen = { ...chooseConflictValue(blank, conflict, back), touched: {} };
  expect(reconcileSuggestions(chosen, twoSides).conflicts.nationalId?.resolved).toBe(true);

  const withCertificate = { ...twoSides, birthCertificate: certScan(certificate) };
  const reopened = reconcileSuggestions(chosen, withCertificate);
  expect(reopened.conflicts.nationalId?.resolved).toBe(false);
  expect(reopened.values.nationalId).toBe(back);
  expect(documentsInConflict(reopened.conflicts)).toEqual([
    'nationalId',
    'nationalIdBack',
    'birthCertificate',
  ]);
  expect(validateHireDraft(reopened.values, reopened.conflicts, true).issues).toContain(
    'conflicts',
  );

  // A certificate that repeats a value HR already saw keeps the conflict resolved.
  const repeat = reconcileSuggestions(chosen, { ...twoSides, birthCertificate: certScan(front) });
  expect(repeat.conflicts.nationalId?.resolved).toBe(true);
});

test('§4 the draft needs a department chosen from the list, and changing it rotates the key', () => {
  const draft = {
    fullName: 'Nour Hany Saleh',
    nationalId: '29806170104513',
    birthDate: '1998-06-17',
    departmentId: '',
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, {}, true)).toEqual({ valid: false, issues: ['departmentId'] });
  const chosen = { ...draft, departmentId: DEPARTMENT };
  expect(validateHireDraft(chosen, {}, true).valid).toBe(true);
  const other = { ...draft, departmentId: '7e2a1b3c-4d5e-4f60-8a1b-2c3d4e5f6a7c' };
  expect(hirePayloadSignature(other, [])).not.toBe(hirePayloadSignature(chosen, []));
});
