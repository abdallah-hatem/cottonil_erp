'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  applyScans,
  birthDateFromId,
  cairoDay,
  chooseConflictValue,
  confirmHire,
  conflictChoices,
  documentKinds,
  documentsInConflict,
  editField,
  emptyHireForm,
  hireAddressMax,
  hireFields,
  hireJobTitleMax,
  hireMotherNameMax,
  hireNameMax,
  hirePayloadSignature,
  isoDay,
  latestStart,
  nextIdempotencyKey,
  normalizeDigits,
  otherBirthDateInId,
  readFrom,
  readOtherwise,
  reconcileSuggestions,
  religions as religionCodes,
  validateHireDraft,
  type DocumentKind,
  type Employee,
  type FieldConflict,
  type Hire,
  type HireDraft,
  type HireForm,
  type HireFormField,
  type HireScans,
  type IdentityField,
  type ListItemRef,
  type Religion,
  type ScanResult,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { Checkbox } from '@/shared/checkbox';
import { DatePicker } from '@/shared/date-picker';
import { Icon } from '@/shared/icon';
import { ListPicker } from '@/shared/list-picker';
import { Choice } from '@/shared/select';
import { DocumentPane, emptySlot, type SlotState } from './document-pane';
import { isPdf, pdfPages, scannableImage } from './pdf-pages';
import { useNewHireLabels, type FieldProblem, type ScanErrorKind } from './labels';

type Slots = Record<DocumentKind, SlotState>;

/** Where the keyboard goes for a problem in each part of the form. */
const fieldIds: Record<HireFormField, string> = {
  fullName: 'nh-fullName',
  nationalId: 'nh-nationalId',
  birthDate: 'nh-birthDate',
  motherName: 'nh-motherName',
  address: 'nh-address',
  religion: 'nh-religion',
  idExpiryDate: 'nh-idExpiryDate',
  departmentId: 'nh-department',
  jobTitle: 'nh-jobTitle',
  startDate: 'nh-startDate',
  confirmed: 'nh-confirm',
};

/** The API's refusals that belong to one field. */
const refusals: Record<string, { field: keyof HireDraft; code: FieldProblem }> = {
  DUPLICATE_ID: { field: 'nationalId', code: 'DUPLICATE_ID' },
  BIRTH_IN_FUTURE: { field: 'birthDate', code: 'BIRTH_IN_FUTURE' },
  UNDER_MIN_AGE: { field: 'birthDate', code: 'UNDER_MIN_AGE' },
  START_TOO_FAR: { field: 'startDate', code: 'START_TOO_FAR' },
  DEPARTMENT_HIDDEN: { field: 'departmentId', code: 'DEPARTMENT_GONE' },
  DEPARTMENT_NOT_FOUND: { field: 'departmentId', code: 'DEPARTMENT_GONE' },
};

/** A line under a field, read out with it (`aria-describedby`). */
interface Note {
  id: string;
  kind: 'problem' | 'warning' | 'read' | 'differs';
  text: string;
}

function mapScanError(err: unknown): ScanErrorKind {
  if (err instanceof ApiError) {
    if (err.status === 413 || err.code === 'IMAGE_TOO_LARGE') return 'tooLarge';
    if (err.status === 415 || err.code === 'UNSUPPORTED_IMAGE') return 'unsupported';
    if (err.status === 422 || err.code === 'UNREADABLE_IMAGE') return 'unreadable';
    // `SCAN_BUSY`, or too many requests: either way a moment later it works.
    if (err.status === 429) return 'busy';
  }
  return 'network';
}

/** What each document at hand said. */
function scansIn(slots: Slots): HireScans {
  return {
    nationalId: slots.nationalId.scan ?? undefined,
    nationalIdBack: slots.nationalIdBack.scan ?? undefined,
    birthCertificate: slots.birthCertificate.scan ?? undefined,
  };
}

/** The scan references the server still holds. */
function liveScanIds(slots: Slots): string[] {
  return documentKinds.flatMap((kind) => {
    const { status, scan } = slots[kind];
    return scan && status !== 'expired' ? [scan.scanId] : [];
  });
}

const identity: readonly string[] = [
  'fullName',
  'nationalId',
  'birthDate',
  'motherName',
  'address',
  'religion',
  'idExpiryDate',
];
const isIdentity = (field: HireFormField): field is IdentityField => identity.includes(field);

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function NewHire() {
  const router = useRouter();
  const {
    ar,
    t,
    docs,
    fields,
    religions,
    fromId,
    problem,
    readFromDocs,
    readOtherwiseBy,
    idBirthDate,
  } = useNewHireLabels();
  const [activeDoc, setActiveDoc] = useState<DocumentKind>('nationalId');
  const [mobileTab, setMobileTab] = useState<'docs' | 'form'>('docs');
  const [slots, setSlots] = useState<Slots>({
    nationalId: emptySlot,
    nationalIdBack: emptySlot,
    birthCertificate: emptySlot,
  });
  const [form, setForm] = useState<HireForm>(emptyHireForm);
  // The chosen department as the picker shows it; the draft holds its id (§4).
  const [department, setDepartment] = useState<ListItemRef | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  // Confirm was pressed with something missing: every field now shows its problem.
  const [checked, setChecked] = useState(false);
  // The API's refusal of one field, shown while the field still holds the refused value.
  const [refused, setRefused] = useState<{
    field: keyof HireDraft;
    code: FieldProblem;
    value: string;
  } | null>(null);
  // The field to take HR to once the edit that asked for it has rendered.
  const [goTo, setGoTo] = useState<{ field: HireFormField } | null>(null);

  const submittingRef = useRef(false);
  const idemRef = useRef<{ key: string | null; signature: string | null }>({
    key: null,
    signature: null,
  });
  const previewUrlsRef = useRef<Record<DocumentKind, string | null>>({
    nationalId: null,
    nationalIdBack: null,
    birthCertificate: null,
  });
  // Scans finish on their own time: each one builds on the refs, never on a stale render.
  const slotsRef = useRef(slots);
  const formRef = useRef(form);

  function commitForm(next: HireForm) {
    formRef.current = next;
    setForm(next);
  }

  /** Every change to the documents goes through here, so the form never outlives a scan (§2). */
  function commitSlots(next: Slots) {
    slotsRef.current = next;
    setSlots(next);
    commitForm(applyScans(formRef.current, scansIn(next)));
  }

  function commitSlot(kind: DocumentKind, next: SlotState) {
    commitSlots({ ...slotsRef.current, [kind]: next });
  }

  useEffect(() => {
    if (!goTo) return;
    const target = document.getElementById(fieldIds[goTo.field]);
    target?.focus({ preventScroll: true });
    // Centred: the sticky confirm bar would cover a field scrolled just into view.
    target?.scrollIntoView({ block: 'center' });
  }, [goTo]);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const kind of documentKinds) {
        const url = urls[kind];
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, []);

  const { values } = form;
  const scans = useMemo(() => scansIn(slots), [slots]);
  const reconciled = useMemo(() => reconcileSuggestions(form, scans), [form, scans]);

  const uploadingCount = documentKinds.filter((k) => slots[k].status === 'uploading').length;
  const uploadedCount = documentKinds.filter((k) => slots[k].previewUrl || slots[k].scan).length;
  const inConflict = documentsInConflict(reconciled.conflicts);
  const unresolvedCount = Object.values(reconciled.conflicts).filter(
    (c) => c && !c.resolved,
  ).length;
  const today = cairoDay();
  const { problems } = validateHireDraft(values, reconciled.conflicts, form.confirmed, today);

  /** The first problem in screen order takes the keyboard; on phones its tab opens first. */
  function showField(field: HireFormField) {
    setMobileTab('form');
    setGoTo({ field });
  }

  function revokePreview(kind: DocumentKind) {
    const existing = previewUrlsRef.current[kind];
    if (existing) {
      URL.revokeObjectURL(existing);
      previewUrlsRef.current[kind] = null;
    }
  }

  function revokeAllPreviews() {
    documentKinds.forEach(revokePreview);
  }

  async function discardScan(scanId: string | undefined) {
    if (!scanId) return;
    try {
      await api('hr/scans/' + scanId, undefined, undefined, { method: 'DELETE' });
    } catch {
      // Best-effort cleanup; abandoned scans also expire server-side
    }
  }

  async function runScan(kind: DocumentKind, file: File, keepPreview: boolean) {
    setSubmitError('');
    const prior = slotsRef.current[kind];
    let previewUrl = previewUrlsRef.current[kind];
    if (!keepPreview || !previewUrl) {
      revokePreview(kind);
      previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current[kind] = previewUrl;
    }

    const reading: SlotState = { file, previewUrl, status: 'uploading', scan: null, error: null };
    commitSlot(kind, reading);
    // Another image took this document's place while this one was being read.
    const superseded = () => slotsRef.current[kind] !== reading;

    if (prior.status !== 'expired') void discardScan(prior.scan?.scanId);

    const body = new FormData();
    body.append('kind', kind);
    body.append('image', file);

    try {
      const { data: scan } = await api<ScanResult>('hr/scans', body);
      if (superseded()) return void discardScan(scan.scanId);
      commitSlot(kind, { ...reading, status: 'ready', scan });
    } catch (err) {
      if (!superseded())
        commitSlot(kind, { ...reading, status: 'error', error: mapScanError(err) });
    }
  }

  async function handleUpload(kind: DocumentKind, file: File) {
    // The scanner reads JPEG and PNG photos: a PDF's pages, and any other image the browser
    // can open (WebP, a photo over the size limit), are turned into one here first.
    let pages: File[];
    try {
      pages = isPdf(file) ? await pdfPages(file) : [await scannableImage(file)];
    } catch {
      const { scan, status } = slotsRef.current[kind];
      revokePreview(kind);
      commitSlot(kind, {
        ...emptySlot,
        status: 'error',
        error: isPdf(file) ? 'pdf' : 'unsupported',
      });
      if (status !== 'expired') void discardScan(scan?.scanId);
      return;
    }
    void runScan(kind, pages[0], false);
    // A scanned card often has its back on the second page: it fills an empty back slot.
    const back = slotsRef.current.nationalIdBack;
    if (kind === 'nationalId' && pages[1] && !back.file && !back.scan)
      void runScan('nationalIdBack', pages[1], false);
  }

  function handleRetry(kind: DocumentKind) {
    const file = slots[kind].file;
    if (file) void runScan(kind, file, true);
  }

  function handleRemove(kind: DocumentKind) {
    const { scan, status } = slotsRef.current[kind];
    revokePreview(kind);
    commitSlot(kind, emptySlot);
    if (status !== 'expired') void discardScan(scan?.scanId);
  }

  function updateField(field: keyof HireDraft, raw: string) {
    setSubmitError('');
    commitForm(
      editField(formRef.current, field, raw, reconciled.conflicts[field as IdentityField]),
    );
  }

  function resolveConflict(conflict: FieldConflict, value: string) {
    setSubmitError('');
    commitForm(chooseConflictValue(formRef.current, conflict, value));
  }

  async function handleCancel() {
    await Promise.allSettled(liveScanIds(slotsRef.current).map((id) => discardScan(id)));
    revokeAllPreviews();
    router.push('/' + (ar ? 'ar' : 'en') + '/hr/employees');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current || uploadingCount > 0) return;
    const first = hireFields.find((field) => problems[field]);
    if (first) {
      setChecked(true);
      showField(first);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setChecked(false);
    setSubmitError('');
    setRefused(null);

    const scanIds = liveScanIds(slots);
    const signature = hirePayloadSignature(values, scanIds);
    const { key } = nextIdempotencyKey(
      idemRef.current.key,
      idemRef.current.signature,
      signature,
      generateUuid,
    );
    idemRef.current = { key, signature };

    const payload: Hire = {
      scanIds,
      confirmed: true,
      fullName: values.fullName.trim(),
      nationalId: normalizeDigits(values.nationalId.trim()),
      birthDate: values.birthDate.trim(),
      motherName: values.motherName.trim() || null,
      address: values.address.trim() || null,
      religion: (values.religion as Religion) || null,
      idExpiryDate: values.idExpiryDate.trim() || null,
      departmentId: values.departmentId,
      jobTitle: values.jobTitle.trim(),
      startDate: values.startDate.trim(),
    };

    try {
      const res = await api<Employee>('hr/employees', payload, undefined, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
      });
      revokeAllPreviews();
      try {
        window.sessionStorage.setItem(
          'cottonil-created-employee',
          JSON.stringify({ id: res.data.id, code: res.data.code, fullName: res.data.fullName }),
        );
      } catch {
        // Ignore storage errors
      }
      router.push('/' + (ar ? 'ar' : 'en') + '/hr/employees');
    } catch (err) {
      // On phones the message is on the form tab, wherever HR went while it was saving.
      setMobileTab('form');
      const refusal = err instanceof ApiError ? refusals[err.code ?? ''] : undefined;
      if (refusal) {
        const { field, code } = refusal;
        if (field === 'departmentId') {
          // Hidden (or gone) since it was chosen: HR picks another shown department.
          setDepartment(null);
          updateField('departmentId', '');
        }
        setRefused({ field, code, value: field === 'departmentId' ? '' : values[field] });
        showField(field);
      } else if (err instanceof ApiError && err.code === 'KEY_REUSED') {
        idemRef.current = { key: null, signature: null };
        setSubmitError(
          t(
            'This submission key was already used with different details. Please click Confirm hire again.',
            'تم استخدام مفتاح الإرسال مع بيانات مختلفة. يرجى الضغط على تأكيد التعيين مرة أخرى.',
          ),
        );
      } else if (err instanceof ApiError && (err.status === 404 || err.code === 'NOT_FOUND')) {
        // The references are gone but the readings stand: HR may confirm the values as they are.
        const expire = (slot: SlotState): SlotState =>
          slot.scan ? { ...slot, status: 'expired', error: 'expired' } : slot;
        commitSlots({
          nationalId: expire(slotsRef.current.nationalId),
          nationalIdBack: expire(slotsRef.current.nationalIdBack),
          birthCertificate: expire(slotsRef.current.birthCertificate),
        });
        setSubmitError(
          t(
            'A scan reference expired. You can re-scan or confirm with your verified values.',
            'انتهت صلاحية مرجع المسح. يمكنك إعادة المسح أو تأكيد الحفظ بالقيم التي راجعتها.',
          ),
        );
      } else if (err instanceof ApiError && err.status === 400) {
        setSubmitError(
          t(
            'Please check all required fields and dates, then try again.',
            'يرجى مراجعة جميع الحقول المطلوبة والتواريخ ثم المحاولة مرة أخرى.',
          ),
        );
      } else {
        setSubmitError(
          t('Could not save the new hire. Please retry.', 'تعذر حفظ بيانات الموظف. حاول مرة أخرى.'),
        );
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  /** How a value reads on screen: a religion by its name, anything else as it is. */
  function shown(field: IdentityField, value: string): string {
    return field === 'religion' ? (religions[value as Religion] ?? value) : value;
  }

  /** The lines under a field, most pressing first. */
  function notesFor(field: HireFormField): Note[] {
    const notes: Omit<Note, 'id'>[] = [];
    const value = field === 'confirmed' ? '' : values[field];
    const refusal = refused?.field === field && refused.value === value ? refused.code : undefined;
    const code = refusal ?? (checked ? problems[field] : undefined);
    if (code) notes.push({ kind: 'problem', text: problem(field, code, value) });
    if (field === 'birthDate') {
      const inId = otherBirthDateInId(values.nationalId, values.birthDate);
      if (inId) notes.push({ kind: 'warning', text: idBirthDate(inId) });
    }
    if (
      field === 'birthDate' &&
      !form.touched.birthDate &&
      values.birthDate &&
      values.birthDate === birthDateFromId(values.nationalId)
    ) {
      notes.push({ kind: 'read', text: fromId });
    }
    if (isIdentity(field) && field !== 'birthDate') {
      const kinds = readFrom(form, field, scans);
      if (kinds.length) notes.push({ kind: 'read', text: readFromDocs(kinds) });
      const other = readOtherwise(form, field, scans);
      if (other)
        notes.push({
          kind: 'differs',
          text: readOtherwiseBy(other.kinds, shown(field, other.value)),
        });
    }
    return notes.map((note) => ({ ...note, id: `${fieldIds[field]}-${note.kind}` }));
  }

  /** A field's lines, and what its control needs to announce them. */
  function noted(field: HireFormField) {
    const notes = notesFor(field);
    return {
      invalid: notes.some((note) => note.kind === 'problem'),
      // Nothing under the field says otherwise, so "Sources agree" may stand above it.
      agreed: notes.every((note) => note.kind === 'read'),
      describedBy: notes.map((note) => note.id).join(' ') || undefined,
      lines: notes.map((note) => (
        <p key={note.id} id={note.id} className="nhNote" data-kind={note.kind}>
          {note.kind === 'read' || note.kind === 'differs' ? (
            <Icon name="idCard" size={14} />
          ) : null}
          <span>{note.text}</span>
        </p>
      )),
    };
  }

  function conflictClass(field: IdentityField) {
    const conflict = reconciled.conflicts[field];
    return conflict && !conflict.resolved ? ' conflict' : '';
  }

  function renderIdentityBadge(field: IdentityField) {
    const conflict = reconciled.conflicts[field];
    if (conflict) {
      return conflict.resolved ? (
        <span className="nhBadge ok">{t('Resolved', 'تم الحسم')}</span>
      ) : (
        <span className="nhBadge warn">{t('Conflict', 'تعارض')}</span>
      );
    }
    if (reconciled.matched[field] && notes[field].agreed) {
      return <span className="nhBadge ok">{t('Sources agree', 'المصادر متطابقة')}</span>;
    }
    return null;
  }

  function renderConflictBox(field: IdentityField) {
    const conflict = reconciled.conflicts[field];
    if (!conflict) return null;
    const ltr = field === 'nationalId' || field === 'idExpiryDate';

    return (
      <div className="nhConflictBox" role="status" data-resolved={conflict.resolved || undefined}>
        <span>
          {conflict.resolved
            ? t(
                'Settled. You can still use the value from another document:',
                'تم الحسم. ما زال بإمكانك استخدام القيمة من مستند آخر:',
              )
            : t(
                'The scanned documents disagree. Choose a source or edit manually:',
                'المستندات الممسوحة غير متطابقة. اختر القيمة الصحيحة أو عدّلها يدوياً:',
              )}
        </span>
        <div className="nhPickRow">
          {conflictChoices(conflict, values[field]).map(({ kind, value, selected }) => (
            <button
              key={kind}
              type="button"
              aria-pressed={selected}
              className={'nhPick' + (selected ? ' selected' : '')}
              onClick={() => resolveConflict(conflict, value)}
            >
              <span className="nhPickSource">{docs[kind]}:</span>{' '}
              <bdi dir={ltr ? 'ltr' : undefined}>{shown(field, value)}</bdi>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const notes = {
    fullName: noted('fullName'),
    nationalId: noted('nationalId'),
    birthDate: noted('birthDate'),
    motherName: noted('motherName'),
    address: noted('address'),
    religion: noted('religion'),
    idExpiryDate: noted('idExpiryDate'),
    departmentId: noted('departmentId'),
    jobTitle: noted('jobTitle'),
    startDate: noted('startDate'),
    confirmed: noted('confirmed'),
  };

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Register new hire', 'تعيين موظف جديد')}</h1>
          <p>
            {t(
              'Scan identity documents locally, resolve any discrepancy, and confirm the employee record.',
              'امسح مستندات الهوية محلياً، وراجع أي تعارض بين القيم، ثم أكّد حفظ سجل الموظف.',
            )}
          </p>
        </div>
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/employees'}>
          <Icon name={ar ? 'caretRight' : 'caretLeft'} />
          {t('Back to employees', 'العودة للموظفين')}
        </Link>
      </div>

      <div className="nhMobileSeg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'docs'}
          className={mobileTab === 'docs' ? 'on' : ''}
          onClick={() => setMobileTab('docs')}
        >
          {t(`Documents (${uploadedCount})`, `المستندات (${uploadedCount})`)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'form'}
          className={mobileTab === 'form' ? 'on' : ''}
          onClick={() => setMobileTab('form')}
        >
          {t('Employee record', 'بيانات الموظف')}
          {unresolvedCount > 0 && <span className="nhDotWarn" aria-hidden="true" />}
        </button>
      </div>

      <div className="nhSplit">
        <DocumentPane
          activeDoc={activeDoc}
          onSelectDoc={setActiveDoc}
          slots={slots}
          inConflict={inConflict}
          onUpload={handleUpload}
          onRetry={handleRetry}
          onRemove={handleRemove}
          hiddenMobile={mobileTab !== 'docs'}
        />

        <form
          className={'box nhPane' + (mobileTab !== 'form' ? ' hideMobile' : '')}
          onSubmit={handleSubmit}
          noValidate
        >
          <div className="flex nhHead">
            <h2 className="grow">{t('Employee record', 'بيانات الموظف')}</h2>
            {unresolvedCount > 0 && (
              <span className="nhBadge warn">
                {t(
                  `${unresolvedCount} conflict${unresolvedCount > 1 ? 's' : ''} to resolve`,
                  `${unresolvedCount} تعارض يحتاج مراجعة`,
                )}
              </span>
            )}
          </div>

          <div className="nhGrid">
            <div
              className={
                'nhField nhSpan2' +
                (reconciled.conflicts.fullName && !reconciled.conflicts.fullName.resolved
                  ? ' conflict'
                  : '')
              }
            >
              <label htmlFor="nh-fullName">
                <span>
                  {fields.fullName}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
                {renderIdentityBadge('fullName')}
              </label>
              <input
                id="nh-fullName"
                name="fullName"
                maxLength={hireNameMax}
                placeholder={t('Youssef Mahmoud Hassan', 'يوسف محمود حسن')}
                required
                aria-invalid={notes.fullName.invalid || undefined}
                aria-describedby={notes.fullName.describedBy}
                value={values.fullName}
                onChange={(e) => updateField('fullName', e.target.value)}
              />
              {notes.fullName.lines}
              {renderConflictBox('fullName')}
            </div>

            <div
              className={
                'nhField' +
                (reconciled.conflicts.nationalId && !reconciled.conflicts.nationalId.resolved
                  ? ' conflict'
                  : '')
              }
            >
              <label htmlFor="nh-nationalId">
                <span>
                  {fields.nationalId}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
                {renderIdentityBadge('nationalId')}
              </label>
              <input
                id="nh-nationalId"
                name="nationalId"
                inputMode="numeric"
                placeholder="29806140104521"
                dir="ltr"
                required
                aria-invalid={notes.nationalId.invalid || undefined}
                aria-describedby={notes.nationalId.describedBy}
                value={values.nationalId}
                onChange={(e) => updateField('nationalId', e.target.value)}
              />
              {notes.nationalId.lines}
              {renderConflictBox('nationalId')}
            </div>

            <div
              className={
                'nhField' +
                (reconciled.conflicts.birthDate && !reconciled.conflicts.birthDate.resolved
                  ? ' conflict'
                  : '')
              }
            >
              <label htmlFor="nh-birthDate">
                <span>
                  {fields.birthDate}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
                {renderIdentityBadge('birthDate')}
              </label>
              <DatePicker
                id="nh-birthDate"
                name="birthDate"
                placeholder="1998-06-14"
                required
                max={isoDay(today)}
                ariaInvalid={notes.birthDate.invalid}
                ariaDescribedBy={notes.birthDate.describedBy}
                value={values.birthDate}
                onChange={(next) => updateField('birthDate', next)}
              />
              {notes.birthDate.lines}
              {renderConflictBox('birthDate')}
            </div>
          </div>

          <div className="nhDivider">{t('From the documents', 'من المستندات')}</div>

          <div className="nhGrid">
            <div className={'nhField nhSpan2' + conflictClass('motherName')}>
              <label htmlFor="nh-motherName">
                <span>{fields.motherName}</span>
                {renderIdentityBadge('motherName')}
              </label>
              <input
                id="nh-motherName"
                name="motherName"
                dir="auto"
                maxLength={hireMotherNameMax}
                placeholder={t('Fatma Mahmoud Ali', 'فاطمة محمود علي')}
                aria-invalid={notes.motherName.invalid || undefined}
                aria-describedby={notes.motherName.describedBy}
                value={values.motherName}
                onChange={(e) => updateField('motherName', e.target.value)}
              />
              {notes.motherName.lines}
              {renderConflictBox('motherName')}
            </div>

            <div className={'nhField nhSpan2' + conflictClass('address')}>
              <label htmlFor="nh-address">
                <span>{fields.address}</span>
                {renderIdentityBadge('address')}
              </label>
              <input
                id="nh-address"
                name="address"
                dir="auto"
                maxLength={hireAddressMax}
                placeholder={t(
                  '12 El-Nasr St. - Maadi - Cairo',
                  '12 شارع النصر - المعادي - القاهرة',
                )}
                aria-invalid={notes.address.invalid || undefined}
                aria-describedby={notes.address.describedBy}
                value={values.address}
                onChange={(e) => updateField('address', e.target.value)}
              />
              {notes.address.lines}
              {renderConflictBox('address')}
            </div>

            <div className={'nhField' + conflictClass('religion')}>
              <label htmlFor="nh-religion">
                <span>{fields.religion}</span>
                {renderIdentityBadge('religion')}
              </label>
              <div id="nh-religion" tabIndex={-1} aria-describedby={notes.religion.describedBy}>
                <Choice
                  label={fields.religion}
                  value={values.religion || 'none'}
                  options={[
                    ['none', t('Not recorded', 'غير مسجلة')] as const,
                    ...religionCodes.map((code) => [code, religions[code]] as const),
                  ]}
                  onChange={(next) => updateField('religion', next === 'none' ? '' : next)}
                />
              </div>
              {notes.religion.lines}
              {renderConflictBox('religion')}
            </div>

            <div className={'nhField' + conflictClass('idExpiryDate')}>
              <label htmlFor="nh-idExpiryDate">
                <span>{fields.idExpiryDate}</span>
                {renderIdentityBadge('idExpiryDate')}
              </label>
              <DatePicker
                id="nh-idExpiryDate"
                name="idExpiryDate"
                placeholder="2030-06-14"
                ariaInvalid={notes.idExpiryDate.invalid}
                ariaDescribedBy={notes.idExpiryDate.describedBy}
                value={values.idExpiryDate}
                onChange={(next) => updateField('idExpiryDate', next)}
              />
              {notes.idExpiryDate.lines}
              {renderConflictBox('idExpiryDate')}
            </div>
          </div>

          <div className="nhDivider">{t('Employment details', 'بيانات التعيين')}</div>

          <div className="nhGrid">
            <div className="nhField" data-invalid={notes.departmentId.invalid || undefined}>
              <label htmlFor="nh-department">
                <span>
                  {fields.department}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
              </label>
              <ListPicker
                id="nh-department"
                path="hr/departments"
                required
                value={department}
                onChange={(next) => {
                  setDepartment(next);
                  updateField('departmentId', next.id);
                }}
                ariaLabel={fields.department}
                ariaDescribedBy={notes.departmentId.describedBy}
                placeholder={t('Choose a department', 'اختر القسم')}
                searchPlaceholder={t('Search departments, like Sewing', 'ابحث عن قسم، مثل الخياطة')}
                copy={{
                  failed: t('Could not load departments.', 'تعذر تحميل الأقسام.'),
                  noMatch: t('No departments found', 'لم يتم العثور على أقسام'),
                  emptyTitle: t('No departments yet', 'لا توجد أقسام بعد'),
                  emptyBody: (
                    <>
                      {t(
                        'HR adds departments on the Departments screen. ',
                        'تضيف الموارد البشرية الأقسام من شاشة الأقسام. ',
                      )}
                      <Link className="nhLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/departments'}>
                        {t('Open Departments', 'فتح الأقسام')}
                      </Link>
                    </>
                  ),
                }}
              />
              {notes.departmentId.lines}
            </div>

            <div className="nhField">
              <label htmlFor="nh-jobTitle">
                <span>
                  {fields.jobTitle}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
              </label>
              <input
                id="nh-jobTitle"
                name="jobTitle"
                maxLength={hireJobTitleMax}
                placeholder={t('Machine Operator', 'مشغل ماكينة')}
                required
                aria-invalid={notes.jobTitle.invalid || undefined}
                aria-describedby={notes.jobTitle.describedBy}
                value={values.jobTitle}
                onChange={(e) => updateField('jobTitle', e.target.value)}
              />
              {notes.jobTitle.lines}
            </div>

            <div className="nhField nhSpan2">
              <label htmlFor="nh-startDate">
                <span>
                  {fields.startDate}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
              </label>
              <DatePicker
                id="nh-startDate"
                name="startDate"
                placeholder="2026-12-20"
                required
                max={isoDay(latestStart(today))}
                ariaInvalid={notes.startDate.invalid}
                ariaDescribedBy={notes.startDate.describedBy}
                value={values.startDate}
                onChange={(next) => updateField('startDate', next)}
              />
              {notes.startDate.lines}
            </div>
          </div>

          <div className="nhConfirmBar">
            {/* In the bar, so it is on screen beside the button that was pressed. */}
            {submitError && (
              <div role="alert" className="nhAlert">
                {submitError}
              </div>
            )}
            <div className="nhVerify">
              <label className="nhCheck" htmlFor="nh-confirm">
                <Checkbox
                  id="nh-confirm"
                  checked={form.confirmed}
                  ariaInvalid={notes.confirmed.invalid}
                  ariaDescribedBy={notes.confirmed.describedBy}
                  onCheckedChange={(next) => commitForm(confirmHire(formRef.current, next))}
                />
                <span>
                  {t(
                    'I verified the identity fields and discard temporary scans on save.',
                    'أؤكد مراجعة بيانات الهوية وحذف صور المسح المؤقتة عند الحفظ.',
                  )}
                </span>
              </label>
              {notes.confirmed.lines}
              {uploadingCount > 0 ? (
                <p role="status" className="nhNote">
                  {t(
                    'Reading a document. You can confirm once it finishes.',
                    'جار قراءة مستند. يمكنك التأكيد بعد انتهائه.',
                  )}
                </p>
              ) : null}
            </div>

            <div className="nhActions">
              <button type="button" onClick={() => void handleCancel()} disabled={submitting}>
                {t('Cancel', 'إلغاء')}
              </button>
              <button type="submit" className="primary" disabled={submitting || uploadingCount > 0}>
                {submitting ? t('Saving…', 'جار الحفظ…') : t('Confirm hire', 'تأكيد التعيين')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
