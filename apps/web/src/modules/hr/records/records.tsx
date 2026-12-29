'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { RecordStatus } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, FormDialog } from '@/shared/form-dialog';
import { monthName, shortDate, thisMonth } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { MonthPicker } from '@/shared/month-picker';
import { Pagination } from '@/shared/pagination';
import { Choice } from '@/shared/select';
import { errorCode, useData } from '@/shared/use-data';
import { useRecordText } from './labels';

const SIZE = 50;

/** What a penalty and an incentive have in common on the list. */
export interface RecordRow {
  id: string;
  employee: { id: string; code: string; fullName: string };
  date: string;
  status: RecordStatus;
  note: string | null;
  cancelReason: string | null;
}

/**
 * A month's penalties or incentives: filter by status, record a new one, approve or cancel the
 * pending ones. Approved records go into that month's payroll; a month payroll approved is final.
 */
export function RecordsScreen<T extends RecordRow>({
  path,
  title,
  description,
  addLabel,
  rulesHref,
  rulesLabel,
  columns,
  newDialog,
  emptyText,
}: {
  path: string;
  title: string;
  description: string;
  addLabel: string;
  rulesHref: string;
  rulesLabel: string;
  /** The record's own columns (violation and level, or rule and value). */
  columns: { header: string; cell: (row: T) => ReactNode }[];
  newDialog: (props: { month: string; onClose: () => void; onSaved: () => void }) => ReactNode;
  emptyText: string;
}) {
  const { t, ar } = useText();
  const words = useRecordText();
  const [month, setMonth] = useState(thisMonth());
  const [status, setStatus] = useState<RecordStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<T | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const query = new URLSearchParams({
    month,
    page: String(page),
    limit: String(SIZE),
    ...(status !== 'ALL' ? { status } : {}),
  });
  const list = useData<T[]>(`${path}?${query}`);
  const lang = ar ? '/ar' : '/en';

  function problem(code: string) {
    return code === 'MONTH_LOCKED'
      ? t(
          'Payroll approved this month: its records are final.',
          'اعتمد قسم الرواتب هذا الشهر: سجلاته نهائية.',
        )
      : code === 'ALREADY_DECIDED'
        ? t('Someone already decided this record.', 'تم البت في هذا السجل بالفعل.')
        : t('Could not change the record. Please retry.', 'تعذر تعديل السجل. حاول مرة أخرى.');
  }

  async function approve(row: T) {
    setBusy(row.id);
    setFailure(null);
    try {
      await api(`${path}/${row.id}/approve`, {});
      list.reload();
    } catch (err) {
      setFailure(problem(errorCode(err)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <Link className="nhBackLink" href={lang + rulesHref}>
          <Icon name="book" />
          {rulesLabel}
        </Link>
        <button type="button" className="primary actionLink" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          {addLabel}
        </button>
      </div>
      {failure ? (
        <p role="alert" className="nhAlert lmAlert">
          {failure}
        </p>
      ) : null}
      <section className="box lmPanel" aria-busy={list.loading}>
        <div className="lmTools flex prTools">
          <div className="prMonth">
            <MonthPicker
              value={month}
              onChange={(next) => {
                setMonth(next);
                setPage(1);
              }}
              placeholder={t('Choose a month', 'اختر شهرًا')}
              ariaLabel={t('Month', 'الشهر')}
            />
          </div>
          <div className="prStatus">
            <Choice
              label={t('Status', 'الحالة')}
              value={status}
              onChange={(next) => {
                setStatus(next);
                setPage(1);
              }}
              options={[
                ['ALL', t('All statuses', 'كل الحالات')],
                ['PENDING', words.statuses.PENDING],
                ['APPROVED', words.statuses.APPROVED],
                ['CANCELLED', words.statuses.CANCELLED],
              ]}
            />
          </div>
        </div>
        {list.failed ? (
          <LoadFailure
            text={t('Could not load the records.', 'تعذر تحميل السجلات.')}
            again={list.reload}
          />
        ) : list.data && list.data.length === 0 ? (
          <div className="empty">
            <h3>
              {t(
                `Nothing in ${monthName(month, false)}`,
                `لا يوجد شيء في ${monthName(month, true)}`,
              )}
            </h3>
            <p>{emptyText}</p>
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable prTable' + (list.loading && list.data ? ' lmDim' : '')}>
              <caption className="srOnly">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Date', 'التاريخ')}</th>
                  <th scope="col">{t('Employee', 'الموظف')}</th>
                  {columns.map((c) => (
                    <th key={c.header} scope="col">
                      {c.header}
                    </th>
                  ))}
                  <th scope="col">{t('Status', 'الحالة')}</th>
                  <th scope="col">
                    <span className="srOnly">{t('Actions', 'إجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="prNowrap">{shortDate(row.date, ar)}</td>
                    <td>
                      <bdi className="words prName">{row.employee.fullName}</bdi>
                      <bdi dir="ltr" className="prCode">
                        {row.employee.code}
                      </bdi>
                      {row.note ? <span className="prSub">{row.note}</span> : null}
                    </td>
                    {columns.map((c) => (
                      <td key={c.header}>{c.cell(row)}</td>
                    ))}
                    <td>
                      <span className="prPill" data-status={row.status}>
                        {words.statuses[row.status]}
                      </span>
                      {row.cancelReason ? <span className="prSub">{row.cancelReason}</span> : null}
                    </td>
                    <td className="prActions">
                      {row.status === 'PENDING' ? (
                        <>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => approve(row)}
                          >
                            <Icon name="check" />
                            {busy === row.id
                              ? t('Approving…', 'جار الاعتماد…')
                              : t('Approve', 'اعتماد')}
                          </button>
                          <button
                            type="button"
                            className="prDanger"
                            disabled={busy !== null}
                            onClick={() => setCancelling(row)}
                          >
                            <Icon name="close" />
                            {t('Cancel', 'إلغاء')}
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          size={SIZE}
          total={list.meta?.total ?? null}
          busy={list.loading}
          onPage={setPage}
        />
      </section>
      {adding
        ? newDialog({
            month,
            onClose: () => setAdding(false),
            onSaved: () => {
              setAdding(false);
              list.reload();
            },
          })
        : null}
      {cancelling ? (
        <CancelDialog
          path={`${path}/${cancelling.id}/cancel`}
          name={cancelling.employee.fullName}
          problem={problem}
          onClose={() => setCancelling(null)}
          onSaved={() => {
            setCancelling(null);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

function CancelDialog({
  path,
  name,
  problem,
  onClose,
  onSaved,
}: {
  path: string;
  name: string;
  problem: (code: string) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useText();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(path, { reason: reason.trim() });
      onSaved();
    } catch (err) {
      setError(problem(errorCode(err)));
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t(`Cancel the record of ${name}`, `إلغاء سجل ${name}`)}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={reason.trim().length > 0}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Cancel record', 'إلغاء السجل')}
    >
      <Field label={t('Reason', 'السبب')} htmlFor="cancel-reason">
        <textarea
          id="cancel-reason"
          placeholder={t('Recorded by mistake', 'سُجل بالخطأ')}
          rows={3}
          maxLength={500}
          value={reason}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
