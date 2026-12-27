import {
  ageOn,
  applyScans,
  cairoDay,
  chooseConflictValue,
  confirmHire,
  conflictChoices,
  documentsInConflict,
  editField,
  emptyHireDraft,
  emptyHireForm,
  fieldsRead,
  hireDateProblems,
  hirePayloadSignature,
  isoDay,
  latestStart,
  nextIdempotencyKey,
  normalizeDigits,
  otherBirthDateInId,
  readFrom,
  readOtherwise,
  reconcileSuggestions,
  validateHireDraft,
  type HireForm,
  type HireScans,
  type ScanResult,
} from '@cottonil/shared';

// A department id from HR's list (§4); the draft holds the id, never typed text.
const DEPARTMENT = '5d1f6a52-3c2b-4e5f-9a1b-2c3d4e5f6a7b';
// The Cairo day the drafts below are checked on: their fixed start dates stay inside the year ahead.
const TODAY = new Date('2026-12-24');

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
  // The birth date is not read from documents: it follows the national ID.
  expect(result.matched).toEqual({ fullName: true, nationalId: true });
  expect(result.values.nationalId).toBe('29805140100427');
  expect(result.values.fullName).toBe('Youssef Mahmoud Hassan');
  expect(result.values.birthDate).toBe('1998-05-14');
});

test('Scenario 2: zero-scan draft requires all six fields and explicit confirmation', () => {
  const partial = {
    ...emptyHireDraft,
    fullName: 'مريم طارق عبد الرحمن',
    nationalId: '٣٠١٠٨٢٢١٢٠١٩٨٤',
    birthDate: '2001-08-22',
    departmentId: DEPARTMENT,
    jobTitle: 'مراقب جودة',
    startDate: '',
  };
  expect(validateHireDraft(partial, {}, false, TODAY)).toEqual({
    valid: false,
    problems: { startDate: 'REQUIRED', confirmed: 'NOT_CONFIRMED' },
  });
  const complete = { ...partial, startDate: '2026-12-21' };
  expect(validateHireDraft(complete, {}, false, TODAY)).toEqual({
    valid: false,
    problems: { confirmed: 'NOT_CONFIRMED' },
  });
  expect(validateHireDraft(complete, {}, true, TODAY)).toEqual({ valid: true, problems: {} });
  expect(validateHireDraft(emptyHireDraft, {}, false, TODAY).problems).toEqual({
    fullName: 'REQUIRED',
    nationalId: 'REQUIRED',
    birthDate: 'REQUIRED',
    departmentId: 'REQUIRED',
    jobTitle: 'REQUIRED',
    startDate: 'REQUIRED',
    confirmed: 'NOT_CONFIRMED',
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
  // Printed dates that disagree raise no conflict: the date comes from the shared ID.
  expect(unresolved.conflicts.birthDate).toBeUndefined();
  expect(unresolved.values.birthDate).toBe('1995-11-03');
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
      TODAY,
    ).problems,
  ).toEqual({ fullName: 'CONFLICT' });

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
      },
    },
    scans,
  );
  expect(resolved.conflicts.fullName?.resolved).toBe(true);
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
      TODAY,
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
  // No national ID, so no birth date: the certificate's printed date is not used.
  expect(result.values.birthDate).toBe('');
  expect(result.values.nationalId).toBe('');
});

test('Scenario 5: rescan preserves manually edited fullName; untouched birthDate follows the ID', () => {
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
  expect(rescanned.values.birthDate).toBe('1999-07-19');
});

test('Scenarios 7 & 8: nextIdempotencyKey reuses key on identical payload and rotates after edits', () => {
  let seq = 0;
  const gen = () => `00000000-0000-4000-8000-00000000000${++seq}`;
  const draft = {
    ...emptyHireDraft,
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
  expect(result.matched).toEqual({ fullName: true });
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

test('a lone back scan fills the national ID (and the date it encodes) and reads 1 of its 3 fields', () => {
  const only = backScan('٢٩٨٠٦١٧٠١٠٤٥٢١');
  const result = reconcileSuggestions(blank, { nationalIdBack: only });
  expect(result.values).toEqual({ ...emptyHireDraft, nationalId: back, birthDate: '1998-06-17' });
  expect(result.matched).toEqual({});
  expect(fieldsRead('nationalIdBack', only)).toBe(1);
  expect(fieldsRead('nationalIdBack', backScan(null))).toBe(0);
  // The front's name; its printed birth date is not counted: the date follows the ID.
  expect(fieldsRead('nationalId', frontScan(null))).toBe(1);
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
    { ...blank, values: before.values },
    conflict,
    '٢٩٨٠٦١٧٠١٠٤٥٢١',
  );
  expect(chosen.values.nationalId).toBe(back);
  const after = reconcileSuggestions(chosen, scans);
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
  expect(validateHireDraft(draft, after.conflicts, true, TODAY).valid).toBe(true);
  expect(validateHireDraft(draft, before.conflicts, true, TODAY).problems).toEqual({
    nationalId: 'CONFLICT',
  });
});

test('ID failing the check digit typed by HR: accepted (manual entry checks 14 digits only)', () => {
  const draft = {
    ...emptyHireDraft,
    fullName: 'Laila Samir Fahmy',
    nationalId: '29806170104514',
    birthDate: '1998-06-17',
    departmentId: DEPARTMENT,
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, {}, true, TODAY)).toEqual({ valid: true, problems: {} });
  expect(
    validateHireDraft({ ...draft, nationalId: '2980617010451' }, {}, true, TODAY).problems,
  ).toEqual({ nationalId: 'NOT_14_DIGITS' });
});

test('a resolved conflict reopens when a later scan brings a value HR has not seen', () => {
  const twoSides = { nationalId: frontScan(front), nationalIdBack: backScan(back) };
  const conflict = reconcileSuggestions(blank, twoSides).conflicts.nationalId!;
  const chosen = chooseConflictValue(blank, conflict, back);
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
  expect(
    validateHireDraft(reopened.values, reopened.conflicts, true, TODAY).problems,
  ).toMatchObject({ nationalId: 'CONFLICT' });

  // A certificate that repeats a value HR already saw keeps the conflict resolved.
  const repeat = reconcileSuggestions(chosen, { ...twoSides, birthCertificate: certScan(front) });
  expect(repeat.conflicts.nationalId?.resolved).toBe(true);
});

test('§4 the draft needs a department chosen from the list, and changing it rotates the key', () => {
  const draft = {
    ...emptyHireDraft,
    fullName: 'Nour Hany Saleh',
    nationalId: '29806170104513',
    birthDate: '1998-06-17',
    departmentId: '',
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, {}, true, TODAY)).toEqual({
    valid: false,
    problems: { departmentId: 'REQUIRED' },
  });
  const chosen = { ...draft, departmentId: DEPARTMENT };
  expect(validateHireDraft(chosen, {}, true, TODAY).valid).toBe(true);
  const other = { ...draft, departmentId: '7e2a1b3c-4d5e-4f60-8a1b-2c3d4e5f6a7c' };
  expect(hirePayloadSignature(other, [])).not.toBe(hirePayloadSignature(chosen, []));
});

// Audit fixes 2026-12-24 (§2). Card A and card B are two different people; synthetic IDs only.
const cardA = {
  fullName: 'Karim Adel Mansour',
  nationalId: '29511030102316',
  birthDate: '1995-11-03',
};
const cardB = { fullName: 'Laila Samir Fahmy', nationalId: front, birthDate: '1998-06-17' };
const frontOf = (read: Parameters<typeof scan>[2]) =>
  scan('nationalId', '11111111-1111-4111-8111-111111111111', read);
const certificateOf = (read: Parameters<typeof scan>[2]) =>
  scan('birthCertificate', '22222222-2222-4222-8222-222222222222', read);
/** The form after each step's documents, one after the other. */
const after = (form: HireForm, ...steps: HireScans[]) => steps.reduce(applyScans, form);
const identity = ({ values: { fullName, nationalId, birthDate } }: HireForm) => ({
  fullName,
  nationalId,
  birthDate,
});
const nothing = { fullName: '', nationalId: '', birthDate: '' };

describe('a value read from a scan leaves with it', () => {
  test('scan A, remove: its values are gone', () => {
    const filled = after(emptyHireForm, { nationalId: frontOf(cardA) });
    expect(identity(filled)).toEqual(cardA);
    expect(identity(after(filled, {}))).toEqual(nothing);
  });

  test('scan A, replace with B that reads only an ID: no name or birth date left', () => {
    const filled = after(emptyHireForm, { nationalId: frontOf(cardA) });
    // The screen empties the slot while B is read, then fills it.
    const replaced = after(filled, {}, { nationalId: frontOf({ nationalId: cardB.nationalId }) });
    const onlyB = { ...nothing, nationalId: cardB.nationalId, birthDate: cardB.birthDate };
    expect(identity(replaced)).toEqual(onlyB);
    // The same holds when the readings swap in one step.
    const swapped = after(filled, { nationalId: frontOf({ nationalId: cardB.nationalId }) });
    expect(identity(swapped)).toEqual(onlyB);
  });

  test('scan A, replace with an unreadable image: nothing of A is left', () => {
    const filled = after(emptyHireForm, { nationalId: frontOf(cardA) });
    expect(identity(after(filled, {}, { nationalId: frontOf({}) }))).toEqual(nothing);
  });

  test("A's name typed over, remove A: the typed name stays, A's other values go", () => {
    const filled = after(emptyHireForm, { nationalId: frontOf(cardA) });
    const typed = editField(filled, 'fullName', 'Karim Adel M. Mansour');
    expect(identity(after(typed, {}))).toEqual({ ...nothing, fullName: 'Karim Adel M. Mansour' });
  });

  test('two scans agree, remove one: the value stays', () => {
    const both = after(
      emptyHireForm,
      { nationalId: frontOf(cardA) },
      { nationalId: frontOf(cardA), birthCertificate: certificateOf(cardA) },
    );
    expect(identity(after(both, { birthCertificate: certificateOf(cardA) }))).toEqual(cardA);
    expect(identity(after(both, { nationalId: frontOf(cardA) }))).toEqual(cardA);
    expect(identity(after(both, {}))).toEqual(nothing);
  });

  test('two scans disagree, remove the one that filled the field: the other fills it', () => {
    const disagreeing = after(
      emptyHireForm,
      { nationalId: frontOf(cardA) },
      { nationalId: frontOf(cardA), birthCertificate: certificateOf(cardB) },
    );
    // Until HR chooses, the first reading stays in the field beside the open conflict.
    expect(identity(disagreeing)).toEqual(cardA);
    expect(identity(after(disagreeing, { birthCertificate: certificateOf(cardB) }))).toEqual(cardB);
  });

  test('three scans disagree on the ID, remove the one that filled it: the field is emptied', () => {
    const others = { nationalIdBack: backScan(back), birthCertificate: certScan(certificate) };
    const all = after(
      emptyHireForm,
      { nationalId: frontOf(cardA) },
      { nationalId: frontOf(cardA), ...others },
    );
    expect(all.values.nationalId).toBe(cardA.nationalId);
    expect(after(all, others).values.nationalId).toBe('');
  });

  test('conflict picked, then the source removed: the picked value goes and the scan left fills the field', () => {
    const scans = { nationalId: frontOf(cardA), birthCertificate: certificateOf(cardB) };
    const filled = after(emptyHireForm, { nationalId: scans.nationalId }, scans);
    const conflict = reconcileSuggestions(filled, scans).conflicts.fullName!;
    const picked = confirmHire(chooseConflictValue(filled, conflict, cardB.fullName), true);
    // Removing the other source changes nothing: the certificate still reads the picked name.
    expect(after(picked, { birthCertificate: scans.birthCertificate }).values.fullName).toBe(
      cardB.fullName,
    );
    const left = after(picked, { nationalId: scans.nationalId });
    expect(left.values.fullName).toBe(cardA.fullName);
    expect(left.confirmed).toBe(false);
    expect(readFrom(left, 'fullName', { nationalId: scans.nationalId })).toEqual(['nationalId']);
    expect(identity(after(left, {}))).toEqual(nothing);
  });

  test("a name picked from A never stays beside B's ID", () => {
    const first = { nationalId: frontOf(cardA), birthCertificate: certificateOf(cardB) };
    const filled = after(emptyHireForm, { nationalId: first.nationalId }, first);
    const conflict = reconcileSuggestions(filled, first).conflicts.fullName!;
    const picked = chooseConflictValue(filled, conflict, cardA.fullName);
    expect(identity(after(picked, {}, { nationalId: frontOf(cardB) }))).toEqual(cardB);
    // Typing first and then picking is still a pick.
    const typedThenPicked = chooseConflictValue(
      editField(filled, 'fullName', 'Someone Else', conflict),
      conflict,
      cardA.fullName,
    );
    expect(identity(after(typedThenPicked, {}))).toEqual(nothing);
  });

  test('a disagreement settled by a pick is open again once the picked scan has left and come back', () => {
    const scans = { nationalId: frontOf(cardA), birthCertificate: certificateOf(cardB) };
    const filled = after(emptyHireForm, { nationalId: scans.nationalId }, scans);
    const conflict = reconcileSuggestions(filled, scans).conflicts.fullName!;
    const picked = chooseConflictValue(filled, conflict, cardA.fullName);
    expect(reconcileSuggestions(picked, scans).conflicts.fullName?.resolved).toBe(true);
    const back = after(picked, { birthCertificate: scans.birthCertificate }, scans);
    expect(back.values.fullName).toBe(cardB.fullName);
    expect(reconcileSuggestions(back, scans).conflicts.fullName?.resolved).toBe(false);
  });

  test("a typed value stays, and the form can say that B's card reads something else", () => {
    const typed = editField(emptyHireForm, 'fullName', cardA.fullName);
    const scans = { nationalId: frontOf(cardB) };
    const scanned = after(typed, scans);
    expect(identity(scanned)).toEqual({ ...cardB, fullName: cardA.fullName });
    expect(readOtherwise(scanned, 'fullName', scans)).toEqual({
      kinds: ['nationalId'],
      value: cardB.fullName,
    });
    // Not for a value a scan filled, one that agrees, or scans that disagree among themselves.
    expect(readOtherwise(scanned, 'nationalId', scans)).toBeNull();
    const agreeing = { nationalId: frontOf(cardA) };
    expect(readOtherwise(after(typed, agreeing), 'fullName', agreeing)).toBeNull();
    const disagreeing = { ...scans, birthCertificate: certificateOf(cardA) };
    expect(readOtherwise(after(typed, disagreeing), 'fullName', disagreeing)).toBeNull();
    expect(readOtherwise(typed, 'fullName', {})).toBeNull();
  });

  test('in-flight scan finishing after an edit: the edit stays, the other fields fill', () => {
    const typed = editField(emptyHireForm, 'fullName', 'Typed While Reading');
    expect(identity(after(typed, { nationalId: frontOf(cardA) }))).toEqual({
      ...cardA,
      fullName: 'Typed While Reading',
    });
  });
});

describe('what a scan filled is marked until HR has looked at it', () => {
  const scans = { nationalId: frontOf(cardA) };
  const filled = after(emptyHireForm, scans);

  test('marked with every document that read it; an empty or typed field is not', () => {
    expect(readFrom(filled, 'fullName', scans)).toEqual(['nationalId']);
    const both = { ...scans, birthCertificate: certificateOf({ ...cardB, ...cardA }) };
    expect(readFrom(after(filled, both), 'fullName', both)).toEqual([
      'nationalId',
      'birthCertificate',
    ]);
    // The birth date is calculated from the ID, never read from a document.
    expect(readFrom(after(filled, both), 'birthDate', both)).toEqual([]);
    expect(readFrom(emptyHireForm, 'fullName', {})).toEqual([]);
    const typed = editField(filled, 'fullName', cardA.fullName);
    expect(readFrom(typed, 'fullName', scans)).toEqual([]);
    expect(readFrom(typed, 'nationalId', scans)).toEqual(['nationalId']);
  });

  test('picking a source removes the mark', () => {
    const two = { ...scans, birthCertificate: certificateOf(cardB) };
    const conflict = reconcileSuggestions(filled, two).conflicts.fullName!;
    const picked = chooseConflictValue(after(filled, two), conflict, cardA.fullName);
    expect(readFrom(picked, 'fullName', two)).toEqual([]);
  });

  test('ticking the confirmation removes the marks; unticking it does not bring them back', () => {
    const ticked = confirmHire(filled, true);
    for (const field of ['fullName', 'nationalId', 'birthDate'] as const) {
      expect(readFrom(ticked, field, scans)).toEqual([]);
      expect(readFrom(confirmHire(ticked, false), field, scans)).toEqual([]);
    }
  });

  test('tick, then scan: unticked, and only the values that changed are marked again', () => {
    const ticked = confirmHire(filled, true);
    const next = { nationalId: frontOf({ ...cardA, fullName: 'Karim Adel El-Mansour' }) };
    const rescanned = after(ticked, next);
    expect(rescanned.confirmed).toBe(false);
    expect(readFrom(rescanned, 'fullName', next)).toEqual(['nationalId']);
    expect(readFrom(rescanned, 'nationalId', next)).toEqual([]);
  });

  test('tick, then a scan that changes no value: still ticked', () => {
    const ticked = confirmHire(filled, true);
    const agreeing = { ...scans, birthCertificate: certificateOf(cardA) };
    expect(after(ticked, agreeing)).toBe(ticked);
  });

  test('tick, then remove the scan: unticked', () => {
    expect(after(confirmHire(filled, true), {}).confirmed).toBe(false);
  });
});

describe('§2 date rules, on the Cairo day', () => {
  const on = (birthDate: string, startDate: string, today = TODAY) =>
    hireDateProblems(birthDate, startDate, today);

  test('born tomorrow: refused as in the future; born today: refused by age', () => {
    expect(on('2026-12-25', '2026-12-24')).toEqual({ birthDate: 'BIRTH_IN_FUTURE' });
    expect(on('2026-12-24', '2026-12-24')).toEqual({ birthDate: 'UNDER_MIN_AGE' });
    expect(on('2026-12-24', '2027-12-24')).toEqual({ birthDate: 'UNDER_MIN_AGE' });
  });

  test('15th birthday on the start date: accepted; a day short: refused', () => {
    expect(on('2012-01-10', '2027-01-10')).toEqual({});
    expect(on('2012-01-10', '2027-01-09')).toEqual({ birthDate: 'UNDER_MIN_AGE' });
    expect(on('2030-01-01', '2031-01-01')).toEqual({
      birthDate: 'BIRTH_IN_FUTURE',
      startDate: 'START_TOO_FAR',
    });
    expect(on('1998-06-17', '1998-06-16')).toEqual({ birthDate: 'UNDER_MIN_AGE' });
  });

  test('born on 29 February: 15 on 1 March of an ordinary year, as ageOn counts it', () => {
    expect(on('2012-02-29', '2027-02-28')).toEqual({ birthDate: 'UNDER_MIN_AGE' });
    expect(on('2012-02-29', '2027-03-01')).toEqual({});
    expect(ageOn(new Date('2012-02-29'), new Date('2027-02-28'))).toBe(14);
  });

  test('start in one year: accepted; a day more: refused', () => {
    expect(on('1998-06-17', '2027-12-24')).toEqual({});
    expect(on('1998-06-17', '2027-12-25')).toEqual({ startDate: 'START_TOO_FAR' });
    // A year after 29 February is 28 February.
    expect(isoDay(latestStart(new Date('2028-02-29')))).toBe('2029-02-28');
  });

  test('today is the Cairo day, not the UTC one', () => {
    // 22:30 UTC on the 24th is already the 25th in Cairo.
    const night = cairoDay(new Date('2026-12-24T22:30:00.000Z'));
    expect(on('1998-06-17', '2027-12-25', night)).toEqual({});
    expect(on('2026-12-25', '2027-01-01', night)).toEqual({ birthDate: 'UNDER_MIN_AGE' });
  });

  test('the screen names one problem for each date, and judges age without a start date', () => {
    const draft = {
      ...emptyHireDraft,
      ...cardA,
      departmentId: DEPARTMENT,
      jobTitle: 'Inspector',
      startDate: '2027-12-25',
    };
    const problems = (changes: Partial<typeof draft>) =>
      validateHireDraft({ ...draft, ...changes }, {}, true, TODAY).problems;
    expect(problems({})).toEqual({ startDate: 'START_TOO_FAR' });
    expect(problems({ birthDate: '2026-12-25', startDate: '2027-01-01' })).toEqual({
      birthDate: 'BIRTH_IN_FUTURE',
    });
    expect(problems({ startDate: '' })).toEqual({ startDate: 'REQUIRED' });
    expect(problems({ birthDate: '2020-01-01', startDate: '' })).toEqual({
      birthDate: 'UNDER_MIN_AGE',
      startDate: 'REQUIRED',
    });
    expect(problems({ birthDate: '1995-02-29', startDate: '2027-1-2' })).toEqual({
      birthDate: 'NOT_A_DATE',
      startDate: 'NOT_A_DATE',
    });
  });
});

test('ID and birth date differ: the ID’s date is reported, and the hire stays valid', () => {
  expect(otherBirthDateInId(front, '1998-06-18')).toBe('1998-06-17');
  expect(otherBirthDateInId('٢٩٨٠٦١٧٠١٠٤٥١٣', '1998-06-18')).toBe('1998-06-17');
  expect(otherBirthDateInId(front, '1998-06-17')).toBeNull();
  // An ID that fails the check digit, or a date still being typed, says nothing.
  expect(otherBirthDateInId('29806170104514', '1998-06-18')).toBeNull();
  expect(otherBirthDateInId(front, '1998-06')).toBeNull();
  const draft = {
    ...emptyHireDraft,
    fullName: cardB.fullName,
    nationalId: front,
    birthDate: '1998-06-18',
    departmentId: DEPARTMENT,
    jobTitle: 'Inspector',
    startDate: '2027-01-02',
  };
  expect(validateHireDraft(draft, {}, true, TODAY).valid).toBe(true);
});

describe('the birth date follows the national ID', () => {
  test('typing an ID fills an untouched birth date; an ID that does not decode empties it', () => {
    const typed = editField(emptyHireForm, 'nationalId', '٢٩٨٠٦١٧٠١٠٤٥٢١');
    expect(typed.values.birthDate).toBe('1998-06-17');
    expect(editField(typed, 'nationalId', '2980').values.birthDate).toBe('');
  });

  test('a birth date HR typed stays; clearing it hands it back to the ID', () => {
    const typed = editField(emptyHireForm, 'nationalId', '29806170104521');
    const own = editField(typed, 'birthDate', '1998-06-18');
    expect(editField(own, 'nationalId', '29511030102316').values.birthDate).toBe('1998-06-18');
    expect(editField(own, 'birthDate', '').values.birthDate).toBe('1998-06-17');
  });
});

describe('fields read only by one document', () => {
  const extra = (
    kind: ScanResult['kind'],
    field: ScanResult['fields'][number]['field'],
    value: string,
  ) => ({
    ...scan(kind, '55555555-5555-4555-8555-555555555555', {}),
    fields: [{ field, value, needsReview: true }],
  });

  test('address from the front, religion and expiry from the back, mother from the certificate', () => {
    const scans = {
      nationalId: extra('nationalId', 'address', '12 شارع النصر - المعادي'),
      nationalIdBack: {
        ...extra('nationalIdBack', 'religion', 'muslim'),
        fields: [
          { field: 'religion' as const, value: 'muslim', needsReview: true },
          { field: 'idExpiryDate' as const, value: '2029-05-14', needsReview: true },
        ],
      },
      birthCertificate: extra('birthCertificate', 'motherName', 'فاطمة محمود علي'),
    };
    const { values } = reconcileSuggestions(emptyHireForm, scans);
    expect(values).toMatchObject({
      address: '12 شارع النصر - المعادي',
      religion: 'muslim',
      idExpiryDate: '2029-05-14',
      motherName: 'فاطمة محمود علي',
    });
    expect(readFrom(after(emptyHireForm, scans), 'motherName', scans)).toEqual([
      'birthCertificate',
    ]);
  });

  test('a document never fills a field it does not carry', () => {
    const { values } = reconcileSuggestions(emptyHireForm, {
      nationalId: extra('nationalId', 'motherName', 'فاطمة محمود علي'),
      birthCertificate: extra('birthCertificate', 'religion', 'muslim'),
    });
    expect(values.motherName).toBe('');
    expect(values.religion).toBe('');
  });

  test('the new fields are optional, but a bad expiry date or an overlong address is refused', () => {
    const draft = {
      ...emptyHireDraft,
      fullName: 'Nour Hany Saleh',
      nationalId: '29806170104521',
      birthDate: '1998-06-17',
      departmentId: DEPARTMENT,
      jobTitle: 'Inspector',
      startDate: '2027-01-02',
    };
    expect(validateHireDraft(draft, {}, true, TODAY).valid).toBe(true);
    expect(
      validateHireDraft(
        { ...draft, idExpiryDate: '2029-02-30', address: 'x'.repeat(301) },
        {},
        true,
        TODAY,
      ).problems,
    ).toEqual({ address: 'TOO_LONG', idExpiryDate: 'NOT_A_DATE' });
  });
});
