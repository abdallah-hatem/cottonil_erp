'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  emptyHireDraft,
  hirePayloadSignature,
  nextIdempotencyKey,
  normalizeDigits,
  reconcileSuggestions,
  validateHireDraft,
  type DocumentKind,
  type Employee,
  type Hire,
  type HireDraft,
  type IdentityField,
  type ScanResult,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { Checkbox } from '@/shared/checkbox';
import { DatePicker } from '@/shared/date-picker';
import { Icon } from '@/shared/icon';
import { DocumentPane, emptySlot, type SlotState } from './document-pane';
import { useNewHireLabels, type ScanErrorKind } from './labels';

function mapScanError(err: unknown): ScanErrorKind {
  if (err instanceof ApiError) {
    if (err.status === 413 || err.code === 'IMAGE_TOO_LARGE') return 'tooLarge';
    if (err.status === 415 || err.code === 'UNSUPPORTED_IMAGE') return 'unsupported';
    if (err.status === 422 || err.code === 'UNREADABLE_IMAGE') return 'unreadable';
  }
  return 'network';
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
  const { ar, t, fields } = useNewHireLabels();
  const [activeDoc, setActiveDoc] = useState<DocumentKind>('nationalId');
  const [mobileTab, setMobileTab] = useState<'docs' | 'form'>('docs');
  const [slots, setSlots] = useState<Record<DocumentKind, SlotState>>({
    nationalId: emptySlot,
    nationalIdBack: emptySlot,
    birthCertificate: emptySlot,
  });
  const [values, setValues] = useState<HireDraft>(emptyHireDraft);
  const [touched, setTouched] = useState<Partial<Record<keyof HireDraft, boolean>>>({});
  const [resolved, setResolved] = useState<Partial<Record<IdentityField, boolean>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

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
  const slotsRef = useRef(slots);
  const valuesRef = useRef(values);
  const touchedRef = useRef(touched);
  const resolvedRef = useRef(resolved);

  useEffect(() => {
    slotsRef.current = slots;
    valuesRef.current = values;
    touchedRef.current = touched;
    resolvedRef.current = resolved;
  }, [slots, values, touched, resolved]);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      if (urls.nationalId) URL.revokeObjectURL(urls.nationalId);
      if (urls.birthCertificate) URL.revokeObjectURL(urls.birthCertificate);
    };
  }, []);

  const scansMap = useMemo(
    () => ({
      nationalId: slots.nationalId.scan ?? undefined,
      birthCertificate: slots.birthCertificate.scan ?? undefined,
    }),
    [slots.nationalId.scan, slots.birthCertificate.scan],
  );

  const reconciled = useMemo(
    () => reconcileSuggestions({ values, touched, resolved }, scansMap),
    [values, touched, resolved, scansMap],
  );

  const activeScanIds = useMemo(
    () =>
      (['nationalId', 'birthCertificate'] as const)
        .map((k) => slots[k].scan?.scanId)
        .filter((id): id is string => Boolean(id)),
    [slots],
  );

  const uploadingCount =
    (slots.nationalId.status === 'uploading' ? 1 : 0) +
    (slots.birthCertificate.status === 'uploading' ? 1 : 0);
  const uploadedCount =
    (slots.nationalId.previewUrl || slots.nationalId.scan ? 1 : 0) +
    (slots.birthCertificate.previewUrl || slots.birthCertificate.scan ? 1 : 0);
  const unresolvedCount = Object.values(reconciled.conflicts).filter(
    (c) => c && !c.resolved,
  ).length;
  const validation = validateHireDraft(values, reconciled.conflicts, confirmed);

  function revokePreview(kind: DocumentKind) {
    const existing = previewUrlsRef.current[kind];
    if (existing) {
      URL.revokeObjectURL(existing);
      previewUrlsRef.current[kind] = null;
    }
  }

  function revokeAllPreviews() {
    revokePreview('nationalId');
    revokePreview('birthCertificate');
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
    const priorScanId = slots[kind].scan?.scanId;
    let previewUrl = previewUrlsRef.current[kind];
    if (!keepPreview || !previewUrl) {
      revokePreview(kind);
      previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current[kind] = previewUrl;
    }

    setSlots((prev) => ({
      ...prev,
      [kind]: {
        file,
        previewUrl,
        status: 'uploading',
        scan: null,
        error: null,
      },
    }));

    if (priorScanId) {
      void discardScan(priorScanId);
    }

    const form = new FormData();
    form.append('kind', kind);
    form.append('image', file);

    try {
      const res = await api<ScanResult>('hr/scans', form);
      const nextScan = res.data;
      const nextSlots: Record<DocumentKind, SlotState> = {
        ...slotsRef.current,
        [kind]: {
          ...slotsRef.current[kind],
          file,
          previewUrl,
          status: 'ready',
          scan: nextScan,
          error: null,
        },
      };
      setSlots(nextSlots);
      const nextReconciled = reconcileSuggestions(
        {
          values: valuesRef.current,
          touched: touchedRef.current,
          resolved: resolvedRef.current,
        },
        {
          nationalId: nextSlots.nationalId.scan ?? undefined,
          birthCertificate: nextSlots.birthCertificate.scan ?? undefined,
        },
      );
      setValues(nextReconciled.values);
    } catch (err) {
      const errorKind = mapScanError(err);
      setSlots((prev) => ({
        ...prev,
        [kind]: {
          ...prev[kind],
          status: 'error',
          scan: null,
          error: errorKind,
        },
      }));
    }
  }

  function handleUpload(kind: DocumentKind, file: File) {
    void runScan(kind, file, false);
  }

  function handleRetry(kind: DocumentKind) {
    const file = slots[kind].file;
    if (file) void runScan(kind, file, true);
  }

  function handleRemove(kind: DocumentKind) {
    const scanId = slots[kind].scan?.scanId;
    revokePreview(kind);
    setSlots((prev) => ({ ...prev, [kind]: emptySlot }));
    void discardScan(scanId);
  }

  function updateField(field: keyof HireDraft, raw: string) {
    setSubmitError('');
    const nextValues = { ...valuesRef.current, [field]: raw };
    const nextTouched = { ...touchedRef.current, [field]: true };
    valuesRef.current = nextValues;
    touchedRef.current = nextTouched;
    setValues(nextValues);
    setTouched(nextTouched);
    if (field === 'fullName' || field === 'nationalId' || field === 'birthDate') {
      const nextResolved = { ...resolvedRef.current, [field]: true };
      resolvedRef.current = nextResolved;
      setResolved(nextResolved);
    }
  }

  function resolveConflict(field: IdentityField, value: string) {
    setSubmitError('');
    const nextVal = field === 'nationalId' ? normalizeDigits(value) : value;
    const nextValues = { ...valuesRef.current, [field]: nextVal };
    const nextResolved = { ...resolvedRef.current, [field]: true };
    valuesRef.current = nextValues;
    resolvedRef.current = nextResolved;
    setValues(nextValues);
    setResolved(nextResolved);
  }

  async function handleCancel() {
    await Promise.allSettled(activeScanIds.map((id) => discardScan(id)));
    revokeAllPreviews();
    router.push('/' + (ar ? 'ar' : 'en') + '/hr/employees');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current || !validation.valid || uploadingCount > 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError('');

    const signature = hirePayloadSignature(values, activeScanIds);
    const { key } = nextIdempotencyKey(
      idemRef.current.key,
      idemRef.current.signature,
      signature,
      generateUuid,
    );
    idemRef.current = { key, signature };

    const payload: Hire = {
      scanIds: activeScanIds,
      confirmed: true,
      fullName: values.fullName.trim(),
      nationalId: normalizeDigits(values.nationalId.trim()),
      birthDate: values.birthDate.trim(),
      department: values.department.trim(),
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
          JSON.stringify({ code: res.data.code, fullName: res.data.fullName }),
        );
      } catch {
        // Ignore storage errors
      }
      router.push('/' + (ar ? 'ar' : 'en') + '/hr/employees');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'KEY_REUSED') {
        idemRef.current = { key: null, signature: null };
        setSubmitError(
          t(
            'This submission key was already used with different details. Please click Confirm hire again.',
            'تم استخدام مفتاح الإرسال مع بيانات مختلفة. يرجى الضغط على تأكيد التعيين مرة أخرى.',
          ),
        );
      } else if (err instanceof ApiError && (err.code === 'DUPLICATE_ID' || err.status === 409)) {
        setSubmitError(
          t(
            'An employee with this national ID already exists.',
            'يوجد موظف مسجّل بهذا الرقم القومي بالفعل.',
          ),
        );
      } else if (err instanceof ApiError && (err.status === 404 || err.code === 'NOT_FOUND')) {
        setSlots((prev) => ({
          nationalId: prev.nationalId.scan
            ? { ...prev.nationalId, status: 'expired', scan: null, error: 'expired' }
            : prev.nationalId,
          nationalIdBack: prev.nationalIdBack.scan
            ? { ...prev.nationalIdBack, status: 'expired', scan: null, error: 'expired' }
            : prev.nationalIdBack,
          birthCertificate: prev.birthCertificate.scan
            ? { ...prev.birthCertificate, status: 'expired', scan: null, error: 'expired' }
            : prev.birthCertificate,
        }));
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

  function renderIdentityBadge(field: IdentityField) {
    const conflict = reconciled.conflicts[field];
    if (conflict) {
      return conflict.resolved ? (
        <span className="nhBadge ok">{t('Resolved', 'تم الحسم')}</span>
      ) : (
        <span className="nhBadge warn">{t('Conflict', 'تعارض')}</span>
      );
    }
    if (reconciled.matched[field]) {
      return <span className="nhBadge ok">{t('Matches both', 'متطابق')}</span>;
    }
    return null;
  }

  function renderConflictBox(field: IdentityField) {
    const conflict = reconciled.conflicts[field];
    if (!conflict) return null;
    const currentNorm =
      field === 'nationalId' ? normalizeDigits(values[field].trim()) : values[field].trim();
    const idNorm =
      field === 'nationalId'
        ? normalizeDigits(conflict.nationalIdValue.trim())
        : conflict.nationalIdValue.trim();
    const certNorm =
      field === 'nationalId'
        ? normalizeDigits(conflict.birthCertificateValue.trim())
        : conflict.birthCertificateValue.trim();

    return (
      <div className="nhConflictBox" role="status">
        <span>
          {t(
            'National ID and Birth certificate disagree. Choose a source or edit manually:',
            'يوجد تعارض بين البطاقة وشهادة الميلاد. اختر القيمة الصحيحة أو عدّلها يدوياً:',
          )}
        </span>
        <div className="nhPickRow">
          <button
            type="button"
            className={'nhPick' + (conflict.resolved && currentNorm === idNorm ? ' selected' : '')}
            onClick={() => resolveConflict(field, conflict.nationalIdValue)}
          >
            {t('ID:', 'البطاقة:')} <bdi>{conflict.nationalIdValue}</bdi>
          </button>
          <button
            type="button"
            className={
              'nhPick' + (conflict.resolved && currentNorm === certNorm ? ' selected' : '')
            }
            onClick={() => resolveConflict(field, conflict.birthCertificateValue)}
          >
            {t('Cert:', 'الشهادة:')} <bdi>{conflict.birthCertificateValue}</bdi>
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Register new hire', 'تسجيل موظف جديد')}</h1>
          <p>
            {t(
              'Scan synthetic identity documents locally, resolve any discrepancy, and confirm the employee record.',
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
          hasConflict={unresolvedCount > 0}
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
                maxLength={150}
                placeholder={t('Youssef Mahmoud Hassan', 'يوسف محمود حسن')}
                required
                value={values.fullName}
                onChange={(e) => updateField('fullName', e.target.value)}
              />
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
                value={values.nationalId}
                onChange={(e) => updateField('nationalId', e.target.value)}
              />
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
                value={values.birthDate}
                onChange={(next) => updateField('birthDate', next)}
              />
              {renderConflictBox('birthDate')}
            </div>
          </div>

          <div className="nhDivider">{t('Employment details', 'بيانات التعيين')}</div>

          <div className="nhGrid">
            <div className="nhField">
              <label htmlFor="nh-department">
                <span>
                  {fields.department}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
              </label>
              <input
                id="nh-department"
                name="department"
                maxLength={100}
                placeholder={t('Production', 'الإنتاج')}
                required
                value={values.department}
                onChange={(e) => updateField('department', e.target.value)}
              />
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
                maxLength={100}
                placeholder={t('Machine Operator', 'مشغل ماكينة')}
                required
                value={values.jobTitle}
                onChange={(e) => updateField('jobTitle', e.target.value)}
              />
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
                value={values.startDate}
                onChange={(next) => updateField('startDate', next)}
              />
            </div>
          </div>

          {submitError && (
            <div role="alert" className="nhAlert">
              {submitError}
            </div>
          )}

          <div className="nhConfirmBar">
            <label className="nhCheck" htmlFor="nh-confirm">
              <Checkbox id="nh-confirm" checked={confirmed} onCheckedChange={setConfirmed} />
              <span>
                {t(
                  'I verified the identity fields and discard temporary scans on save.',
                  'أؤكد مراجعة بيانات الهوية وحذف صور المسح المؤقتة عند الحفظ.',
                )}
              </span>
            </label>

            <div className="nhActions">
              <button type="button" onClick={() => void handleCancel()} disabled={submitting}>
                {t('Cancel', 'إلغاء')}
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!validation.valid || submitting || uploadingCount > 0}
              >
                {submitting ? t('Saving…', 'جار الحفظ…') : t('Confirm hire', 'تأكيد التعيين')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
