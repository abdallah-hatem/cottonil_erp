'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  applyScans,
  cairoDay,
  chooseConflictValue,
  confirmHire,
  conflictChoices,
  documentKinds,
  documentsInConflict,
  editField,
  emptyHireForm,
  hireFields,
  hireJobTitleMax,
  hireNameMax,
  hirePayloadSignature,
  isIdentityField,
  isoDay,
  latestStart,
  nextIdempotencyKey,
  normalizeDigits,
  otherBirthDateInId,
  readFrom,
  readOtherwise,
  reconcileSuggestions,
  validateHireDraft,
  type DocumentKind,
  type Employee,
  type FieldConflict,
  type FileKind,
  type Hire,
  type HireDraft,
  type HireForm,
  type HireFormField,
  type HireScans,
  type IdentityField,
  type ListItemRef,
  type ScanResult,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { Checkbox } from '@/shared/checkbox';
import { DatePicker } from '@/shared/date-picker';
import { Icon } from '@/shared/icon';
import { ListPicker } from '@/shared/list-picker';
import { useTab } from '@/shared/tab-store';
import { saveExpiry, uploadFile } from '../employees/documents';
import { CREATED, type Created } from '../employees/created-banner';
import { MoreDocuments, moreKinds, type MoreFiles } from './more-documents';
import { DocumentPane, emptySlot, type SlotState } from './document-pane';
import { isPdf, pdfDocuments, UnusablePdf } from './pdf-documents';
import { useNewHireLabels, type FieldProblem, type ScanErrorKind } from './labels';

type Slots = Record<DocumentKind, SlotState>;

/** Where the keyboard goes for a problem in each part of the form. */
const fieldIds: Record<HireFormField, string> = {
  fullName: 'nh-fullName',
  nationalId: 'nh-nationalId',
  birthDate: 'nh-birthDate',
  motherName: 'nh-motherName',
  idExpiryDate: 'nh-idExpiryDate',
  departmentId: 'nh-department',
  jobTitle: 'nh-jobTitle',
  startDate: 'nh-startDate',
  confirmed: 'nh-confirm',
};

/** What each scanned document is kept as. */
const keptAs: Record<DocumentKind, FileKind> = {
  nationalId: 'idCardFront',
  nationalIdBack: 'idCardBack',
  birthCertificate: 'birthCertificate',
};

/** An ID card's documents, in the order a PDF holds them. */
const cardSides: readonly DocumentKind[] = ['nationalId', 'nationalIdBack'];
/** The limit the API sets for a photo. */
const maxPdfBytes = 8 * 1024 * 1024;

/** How reading one picture ended. */
type Reading = Pick<SlotState, 'scan' | 'error'> & { status: 'ready' | 'error' };

const hasNumber = ({ scan }: Reading) =>
  !!scan?.fields.some((f) => f.field === 'nationalId' && f.value);

/** The API's refusals that belong to one field. */
const refusals: Record<string, { field: keyof HireDraft; code: FieldProblem }> = {
  DUPLICATE_ID: { field: 'nationalId', code: 'DUPLICATE_ID' },
  DUPLICATE_ID_ARCHIVED: { field: 'nationalId', code: 'DUPLICATE_ID_ARCHIVED' },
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
  const { ar, t, docs, fields, problem, readFromDocs, readOtherwiseBy, idBirthDate } =
    useNewHireLabels();
  const [activeDoc, setActiveDoc] = useState<DocumentKind>('nationalId');
  const [mobileTab, setMobileTab] = useState<'docs' | 'form'>('docs');
  const [slots, setSlots] = useState<Slots>({
    nationalId: emptySlot,
    nationalIdBack: emptySlot,
    birthCertificate: emptySlot,
  });
  // Papers no scan reads: kept with the record, never needed to save it.
  const [more, setMore] = useState<MoreFiles>({});
  const [militaryExpiry, setMilitaryExpiry] = useState('');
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
  const leftRef = useRef(false);
  const tab = useTab();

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
    leftRef.current = false;
    return () => {
      leftRef.current = true;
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

  /** Shows `file` in its place as being read. */
  function startReading(kind: DocumentKind, file: File, keepPreview: boolean): SlotState {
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
    if (prior.status !== 'expired') void discardScan(prior.scan?.scanId);
    return reading;
  }

  async function read(kind: DocumentKind, file: File): Promise<Reading> {
    const body = new FormData();
    body.append('kind', kind);
    body.append('image', file);
    try {
      const { data: scan } = await api<ScanResult>('hr/scans', body);
      return { status: 'ready', scan, error: null };
    } catch (err) {
      return { status: 'error', scan: null, error: mapScanError(err) };
    }
  }

  /** Puts what was read in its place, unless another file took it or HR left meanwhile. */
  function finishReading(kind: DocumentKind, reading: SlotState, result: Reading) {
    if (leftRef.current || slotsRef.current[kind] !== reading)
      return void discardScan(result.scan?.scanId);
    commitSlot(kind, { ...reading, ...result });
  }

  async function runScan(kind: DocumentKind, file: File, keepPreview: boolean) {
    const reading = startReading(kind, file, keepPreview);
    finishReading(kind, reading, await read(kind, file));
  }

  /** A PDF becomes pictures here, then each is scanned like a photo (§2, 2026-12-28). */
  async function openPdf(kind: DocumentKind, file: File) {
    setSubmitError('');
    const prior = slotsRef.current[kind];
    revokePreview(kind);
    const opening: SlotState = { ...emptySlot, status: 'uploading' };
    commitSlot(kind, opening);
    if (prior.status !== 'expired') void discardScan(prior.scan?.scanId);
    // HR left the page or chose another file while this one was opening.
    const superseded = () => leftRef.current || slotsRef.current[kind] !== opening;

    if (file.size > maxPdfBytes)
      return commitSlot(kind, { ...emptySlot, status: 'error', error: 'tooLarge' });
    const side = cardSides.indexOf(kind);
    let pictures: File[];
    try {
      pictures = await pdfDocuments(file, side >= 0);
    } catch (err) {
      if (superseded()) return;
      const failed: SlotState = { ...emptySlot, status: 'error' };
      // Kept for Retry only when the file is not at fault.
      if (err instanceof UnusablePdf) commitSlot(kind, { ...failed, error: 'pdf' });
      else commitSlot(kind, { ...failed, file, error: 'network' });
      return;
    }
    if (superseded()) return;
    if (pictures.length === 1) return void runScan(kind, pictures[0], false);
    const other = slotsRef.current[cardSides[1 - side]];
    if (other.file || other.scan || other.status === 'uploading')
      return void runScan(kind, pictures[side], false);
    await scanBothSides(pictures);
  }

  /**
   * The front comes first in a PDF. When no number is read that way, the sides are tried the other
   * way round, and that is kept only if it reads one: a name read the first time is never lost.
   */
  async function scanBothSides([first, second]: File[]) {
    const front = startReading('nationalId', first, false);
    const back = startReading('nationalIdBack', second, false);
    const inOrder = await Promise.all([read('nationalId', first), read('nationalIdBack', second)]);
    const stillHere = () =>
      !leftRef.current &&
      slotsRef.current.nationalId === front &&
      slotsRef.current.nationalIdBack === back;
    const wrongWay =
      !hasNumber(inOrder[0]) &&
      (inOrder[0].status === 'ready' || inOrder[0].error === 'unreadable') &&
      inOrder[1].error === 'unreadable';
    if (wrongWay && stillHere()) {
      const swapped = await Promise.all([
        read('nationalId', second),
        read('nationalIdBack', first),
      ]);
      if (stillHere() && swapped.some(hasNumber)) {
        void discardScan(inOrder[0].scan?.scanId);
        finishReading('nationalId', startReading('nationalId', second, false), swapped[0]);
        finishReading('nationalIdBack', startReading('nationalIdBack', first, false), swapped[1]);
        return;
      }
      swapped.forEach(({ scan }) => void discardScan(scan?.scanId));
    }
    finishReading('nationalId', front, inOrder[0]);
    finishReading('nationalIdBack', back, inOrder[1]);
  }

  function handleUpload(kind: DocumentKind, file: File) {
    if (isPdf(file)) void openPdf(kind, file);
    else void runScan(kind, file, false);
  }

  function handleRetry(kind: DocumentKind) {
    const file = slots[kind].file;
    if (!file) return;
    if (isPdf(file)) void openPdf(kind, file);
    else void runScan(kind, file, true);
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
    leftRef.current = true;
    await Promise.allSettled(liveScanIds(slotsRef.current).map((id) => discardScan(id)));
    revokeAllPreviews();
    router.push('/' + (ar ? 'ar' : 'en') + '/hr/employees');
  }

  /** Keeps the chosen files with the new record; how many could not be. The hire stands either way. */
  async function keepFiles(employeeId: string) {
    const files = [
      ...documentKinds.map((kind) => [keptAs[kind], slotsRef.current[kind].file] as const),
      ...moreKinds.map((kind) => [kind, more[kind]] as const),
    ];
    let unsaved = 0;
    // One at a time: each may be 8 MiB.
    for (const [kind, file] of files) {
      if (!file) continue;
      try {
        await uploadFile(employeeId, kind, file);
      } catch {
        unsaved++;
      }
    }
    if (more.militaryCertificate && /^\d{4}-\d{2}-\d{2}$/.test(militaryExpiry))
      await saveExpiry(employeeId, 'militaryCertificate', militaryExpiry).catch(() => unsaved++);
    return unsaved;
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
      const { id, code, fullName } = res.data;
      const unsaved = await keepFiles(id);
      revokeAllPreviews();
      tab.write(CREATED, { id, code, fullName, unsaved } satisfies Created);
      // HR went elsewhere while it was saving, perhaps to another company: they stay there.
      if (leftRef.current) return;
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
    if (isIdentityField(field)) {
      const kinds = readFrom(form, field, scans);
      if (kinds.length) notes.push({ kind: 'read', text: readFromDocs(kinds) });
      const other = readOtherwise(form, field, scans);
      if (other) notes.push({ kind: 'differs', text: readOtherwiseBy(other.kinds, other.value) });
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
    const ltr = field !== 'fullName' && field !== 'motherName';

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
              <bdi dir={ltr ? 'ltr' : undefined}>{value}</bdi>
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
        >
          <MoreDocuments
            files={more}
            onChange={setMore}
            militaryExpiry={militaryExpiry}
            onMilitaryExpiry={setMilitaryExpiry}
            disabled={submitting}
          />
        </DocumentPane>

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

            {/* One document each can read these, so they never conflict. */}
            <div className="nhField">
              <label htmlFor="nh-motherName">
                <span>{fields.motherName}</span>
              </label>
              <input
                id="nh-motherName"
                name="motherName"
                maxLength={hireNameMax}
                placeholder={t('Fatma Mahmoud Ali', 'فاطمة محمود علي')}
                aria-invalid={notes.motherName.invalid || undefined}
                aria-describedby={notes.motherName.describedBy}
                value={values.motherName}
                onChange={(e) => updateField('motherName', e.target.value)}
              />
              {notes.motherName.lines}
            </div>

            <div className="nhField">
              <label htmlFor="nh-idExpiryDate">
                <span>{fields.idExpiryDate}</span>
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
                    'I verified the identity fields. The documents are kept with the employee’s record.',
                    'أؤكد مراجعة بيانات الهوية. تُحفظ المستندات مع سجل الموظف.',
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
