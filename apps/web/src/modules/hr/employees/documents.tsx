'use client';
import { useEffect, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import {
  canExpire,
  cairoDay,
  fileKinds,
  isoDay,
  maxFileBytes,
  type EmployeeDocuments,
  type EmployeeFile,
  type ExpiringKind,
  type FileKind,
} from '@cottonil/shared';
import { api, ApiError, apiFile } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { Field, FormDialog } from '@/shared/form-dialog';
import { Icon } from '@/shared/icon';
import { useFileLabels, useLabels } from './labels';
import { employeesPath, Failure, useRecord } from './parts';

const extensions: Record<EmployeeFile['type'], string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};
const pathOf = (employeeId: string) => `${employeesPath}/${employeeId}/documents`;

/** Keeps a file for an employee. */
export function uploadFile(employeeId: string, kind: FileKind, file: File) {
  const body = new FormData();
  body.append('kind', kind);
  body.append('file', file);
  return api<EmployeeDocuments>(pathOf(employeeId), body);
}
export function saveExpiry(employeeId: string, kind: ExpiringKind, expiryDate: string | null) {
  return api<EmployeeDocuments>(pathOf(employeeId) + '/expiry', { kind, expiryDate }, undefined, {
    method: 'PUT',
  });
}

/** One file, shown over the page. It is fetched like any record, so an expired session renews. */
function Preview({
  title,
  path,
  type,
  onDownload,
  onClose,
}: {
  title: string;
  path: string;
  type: EmployeeFile['type'];
  onDownload: () => void;
  onClose: () => void;
}) {
  const { t, ar } = useLabels();
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let made: string | undefined;
    apiFile(path, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="profile box ndDialog docPreview"
          aria-describedby={undefined}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <div className="flex">
            <Dialog.Title className="grow">{title}</Dialog.Title>
            <button type="button" onClick={onDownload}>
              <Icon name="download" />
              {t('Download', 'تنزيل')}
            </button>
            <Dialog.Close aria-label={t('Close', 'إغلاق')}>
              <Icon name="close" />
            </Dialog.Close>
          </div>
          {failed ? (
            <p role="alert">{t('Could not open the file.', 'تعذر فتح الملف.')}</p>
          ) : !url ? (
            <p role="status">{t('Opening…', 'جار الفتح…')}</p>
          ) : type === 'application/pdf' ? (
            <iframe src={url} title={title} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={title} />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ExpiryDialog({
  employeeId,
  kind,
  expiryDate,
  onClose,
  onSaved,
}: {
  employeeId: string;
  kind: ExpiringKind;
  expiryDate: string | null;
  onClose: () => void;
  onSaved: (next: EmployeeDocuments) => void;
}) {
  const { t } = useLabels();
  const { kinds } = useFileLabels();
  const [value, setValue] = useState(expiryDate ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved((await saveExpiry(employeeId, kind, value || null)).data);
    } catch {
      setError(t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'));
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t('Expiry date', 'تاريخ الانتهاء') + ' · ' + kinds[kind]}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value)}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <Field
        label={t('Expiry date', 'تاريخ الانتهاء')}
        htmlFor="doc-expiry"
        hint={t('Leave it empty if there is none.', 'اتركه فارغًا إن لم يوجد.')}
      >
        <DatePicker id="doc-expiry" value={value} onChange={setValue} placeholder="2030-06-14" />
      </Field>
    </FormDialog>
  );
}

/** An employee's papers: what is kept, what is missing, and each file to preview or download. */
export function Documents({
  employeeId,
  code,
  onChange,
}: {
  employeeId: string;
  /** Names a downloaded file, with its kind. */
  code: string;
  onChange?: (next: EmployeeDocuments) => void;
}) {
  const { t, date, dateTime } = useLabels();
  const { kinds } = useFileLabels();
  const loaded = useRecord<EmployeeDocuments>(pathOf(employeeId));
  const [changed, setChanged] = useState<EmployeeDocuments>();
  const [busy, setBusy] = useState<FileKind | null>(null);
  const [problem, setProblem] = useState<{ kind: FileKind; text: string } | null>(null);
  const [shown, setShown] = useState<EmployeeFile | null>(null);
  const [dating, setDating] = useState<ExpiringKind | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const wanted = useRef<FileKind>('idCardFront');
  const docs = changed ?? loaded.record;
  const today = isoDay(cairoDay());

  function take(next: EmployeeDocuments) {
    setChanged(next);
    onChange?.(next);
  }
  async function upload(kind: FileKind, file: File) {
    setProblem(null);
    const tooLarge = t('The file is larger than 8 MiB.', 'حجم الملف أكبر من 8 ميجابايت.');
    if (file.size > maxFileBytes) return setProblem({ kind, text: tooLarge });
    setBusy(kind);
    try {
      take((await uploadFile(employeeId, kind, file)).data);
      // A new card or certificate has a date of its own.
      if (canExpire(kind)) setDating(kind);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setProblem({
        kind,
        text:
          status === 413
            ? tooLarge
            : status === 415
              ? t('Use a JPEG, PNG or PDF file.', 'استخدم ملف JPEG أو PNG أو PDF.')
              : t('Could not save the file. Please retry.', 'تعذر حفظ الملف. حاول مرة أخرى.'),
      });
    } finally {
      setBusy(null);
    }
  }
  async function download(file: EmployeeFile) {
    setProblem(null);
    try {
      const url = URL.createObjectURL(await apiFile(pathOf(employeeId) + '/' + file.id));
      const link = document.createElement('a');
      link.href = url;
      const day = file.current ? '' : '-' + file.uploadedAt.slice(0, 10);
      link.download = `${code}-${file.kind}${day}.${extensions[file.type]}`;
      link.click();
      // After the browser has taken it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setProblem({
        kind: file.kind,
        text: t('Could not download the file.', 'تعذر تنزيل الملف.'),
      });
    }
  }
  const open = (file: EmployeeFile) => (
    <>
      <button
        type="button"
        className="nhSmallBtn"
        aria-label={t('Preview', 'معاينة') + ' ' + kinds[file.kind]}
        onClick={() => setShown(file)}
      >
        <Icon name="show" />
        {t('Preview', 'معاينة')}
      </button>
      <button
        type="button"
        className="nhSmallBtn"
        aria-label={t('Download', 'تنزيل') + ' ' + kinds[file.kind]}
        onClick={() => void download(file)}
      >
        <Icon name="download" />
        {t('Download', 'تنزيل')}
      </button>
    </>
  );

  if (loaded.error && !docs) return <Failure again={loaded.again} />;
  if (!docs) return <p role="status">{t('Loading…', 'جار التحميل…')}</p>;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,application/pdf,.pdf"
        className="srOnly"
        // The visible upload buttons open this input; hide it so it is not one more control.
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void upload(wanted.current, file);
        }}
      />
      <ul className="docList">
        {fileKinds.map((kind) => {
          const files = docs.files.filter((f) => f.kind === kind);
          const needed = docs.needed.includes(kind);
          // Not asked of women, unless there is one on file.
          if (kind === 'militaryCertificate' && !needed && !files.length) return null;
          const current = files.find((f) => f.current);
          const older = files.filter((f) => !f.current);
          const expiry = canExpire(kind) ? docs.expiry[kind] : null;
          return (
            <li key={kind} aria-label={kinds[kind]}>
              <div className="docRow">
                <div className="grow">
                  <strong>{kinds[kind]}</strong>
                  <small>
                    {current
                      ? t('Added', 'أُضيف') + ' ' + dateTime(current.uploadedAt)
                      : needed
                        ? null
                        : t('Optional', 'اختياري')}
                    {expiry ? (
                      <span className={expiry < today ? 'docExpired' : undefined}>
                        {current ? ' · ' : ''}
                        {(expiry < today ? t('Expired', 'انتهى في') : t('Expires', 'ينتهي في')) +
                          ' ' +
                          date(expiry)}
                      </span>
                    ) : null}
                  </small>
                </div>
                {!current && needed ? (
                  <span className="nhBadge warn">{t('Missing', 'ناقص')}</span>
                ) : null}
                <div className="docActions">
                  {current ? open(current) : null}
                  {canExpire(kind) ? (
                    <button
                      type="button"
                      className="nhSmallBtn"
                      aria-label={t('Expiry date', 'تاريخ الانتهاء') + ' ' + kinds[kind]}
                      onClick={() => setDating(kind)}
                    >
                      <Icon name="calendar" />
                      {t('Expiry date', 'تاريخ الانتهاء')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="nhSmallBtn"
                    disabled={busy !== null}
                    aria-label={
                      (current ? t('Replace', 'استبدال') : t('Upload', 'رفع')) + ' ' + kinds[kind]
                    }
                    onClick={() => {
                      wanted.current = kind;
                      input.current?.click();
                    }}
                  >
                    <Icon name="upload" />
                    {busy === kind
                      ? t('Saving…', 'جار الحفظ…')
                      : current
                        ? t('Replace', 'استبدال')
                        : t('Upload', 'رفع')}
                  </button>
                </div>
              </div>
              {problem?.kind === kind ? <p role="alert">{problem.text}</p> : null}
              {older.length ? (
                <details>
                  <summary>
                    {t(`Earlier versions (${older.length})`, `نسخ سابقة (${older.length})`)}
                  </summary>
                  {older.map((file) => (
                    <div key={file.id} className="docRow">
                      <small className="grow">{dateTime(file.uploadedAt)}</small>
                      <div className="docActions">{open(file)}</div>
                    </div>
                  ))}
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
      {shown ? (
        <Preview
          title={kinds[shown.kind]}
          path={pathOf(employeeId) + '/' + shown.id}
          type={shown.type}
          onDownload={() => void download(shown)}
          onClose={() => setShown(null)}
        />
      ) : null}
      {dating ? (
        <ExpiryDialog
          employeeId={employeeId}
          kind={dating}
          expiryDate={docs.expiry[dating]}
          onClose={() => setDating(null)}
          onSaved={(next) => {
            take(next);
            setDating(null);
          }}
        />
      ) : null}
    </>
  );
}

/** The same, opened from a directory card. */
export function DocumentsDialog({
  employeeId,
  code,
  fullName,
  onClose,
}: {
  employeeId: string;
  code: string;
  fullName: string;
  /** `changed`: a file or a date was saved, so the list behind may be out of date. */
  onClose: (changed: boolean) => void;
}) {
  const { t, ar } = useLabels();
  const changed = useRef(false);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose(changed.current)}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="profile box ndDialog fdWide"
          aria-describedby={undefined}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <div className="flex">
            <Dialog.Title className="grow">
              {t('Documents', 'المستندات')} · <bdi className="words">{fullName}</bdi>
            </Dialog.Title>
            <Dialog.Close aria-label={t('Close', 'إغلاق')}>
              <Icon name="close" />
            </Dialog.Close>
          </div>
          <div className="ndBody scrollbar-clean">
            <Documents
              employeeId={employeeId}
              code={code}
              onChange={() => (changed.current = true)}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
