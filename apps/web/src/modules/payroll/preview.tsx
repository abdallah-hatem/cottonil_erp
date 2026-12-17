'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  formatAmount,
  type Adjustment,
  type PayrollEmployeeOption,
  type Preview,
  type PreviewInput,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { EmployeePicker } from '@/shared/employee-picker';
import { Icon } from '@/shared/icon';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { MonthPicker } from '@/shared/month-picker';
import { usePayrollLabels, type Failure, type ListKind, type RowProblem } from './labels';

/*
 * Pay preview · Option B (Split Calculator). Numbered input cards beside a sticky summary; on
 * phones the summary's net and the Preview button ride in a sticky bottom bar. Every figure shown
 * comes from `POST /hr/payroll/preview` — the browser never adds anything up. Inputs live only in
 * this component's state (no URL, storage or telemetry), so a reload, leaving the page or switching
 * language starts empty (§3 "the preview keeps nothing").
 */

/** Rows per list, the same cap the API enforces (§3). */
export const MAX_ROWS = 100;
/** Characters per adjustment label (§3). */
export const MAX_LABEL = 100;

interface Row {
  key: string;
  label: string;
  amount: number | null;
}

interface Shown {
  preview: Preview;
  employee: PayrollEmployeeOption;
}

/** Characters as a person counts them (an emoji is one), as the API's length check does. */
function length(text: string): number {
  return [...text].length;
}

function rowProblems(row: Row): RowProblem[] {
  const label = row.label.trim();
  const problems: RowProblem[] = [];
  if (!label) problems.push('blank');
  else if (length(label) > MAX_LABEL) problems.push('long');
  if (row.amount === null) problems.push('amount');
  return problems;
}

function toAdjustments(rows: Row[]): Adjustment[] {
  return rows.map((row) => ({ label: row.label.trim(), amount: row.amount ?? 0 }));
}

function monthName(month: string, ar: boolean): string {
  const [year, index] = month.split('-').map(Number);
  if (!year || !index) return month;
  return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, index - 1, 1)));
}

/** Long figures (the largest safe amount is 21 characters) step down a size so nothing overflows. */
function sizeFor(value: number | null | undefined): 'long' | undefined {
  return value != null && formatAmount(value).length > 12 ? 'long' : undefined;
}

export function PayPreview() {
  const { ar } = useText();
  // Switching language starts a fresh screen, like a reload: nothing typed carries over.
  return <Calculator key={ar ? 'ar' : 'en'} />;
}

function Calculator() {
  const L = usePayrollLabels();
  const { ar } = L;
  const nextKey = useRef(0);
  const version = useRef(0);
  const busyRef = useRef(false);
  const [employee, setEmployee] = useState<PayrollEmployeeOption | null>(null);
  const [month, setMonth] = useState('');
  const [base, setBase] = useState<number | null>(null);
  const [lists, setLists] = useState<Record<ListKind, Row[]>>({ additions: [], deductions: [] });
  const [checked, setChecked] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  // Where the keyboard goes once the edit an event handler just made has rendered (a new row's
  // label, the next remove button, the first field to fix). A ref, so focusing never re-renders.
  const focusAfterRender = useRef<string | null>(null);

  useEffect(() => {
    const id = focusAfterRender.current;
    if (!id) return;
    focusAfterRender.current = null;
    document.getElementById(id)?.focus();
  });

  /** Any edit after a preview makes the figures stale until the next Preview (spec default 7). */
  function edited() {
    version.current += 1;
    setStale(true);
    setFailure(null);
  }

  function changeRows(kind: ListKind, update: (rows: Row[]) => Row[]) {
    setLists((current) => ({ ...current, [kind]: update(current[kind]) }));
    edited();
  }

  function addRow(kind: ListKind) {
    if (lists[kind].length >= MAX_ROWS) return;
    const key = `r${nextKey.current++}`;
    changeRows(kind, (rows) =>
      rows.length >= MAX_ROWS ? rows : [...rows, { key, label: '', amount: null }],
    );
    focusAfterRender.current = `pp-${key}-label`;
  }

  function removeRow(kind: ListKind, index: number) {
    const rows = lists[kind];
    changeRows(kind, (current) => current.filter((_, i) => i !== index));
    // Keep the keyboard in the list: the next row's remove button, else the add button.
    const next = rows[index + 1] ?? rows[index - 1];
    focusAfterRender.current = next ? `pp-${next.key}-remove` : `pp-${kind}-add`;
  }

  const problems = {
    employee: employee === null,
    month: month === '',
    base: base === null,
    rows: Object.fromEntries(
      [...lists.additions, ...lists.deductions].map((row) => [row.key, rowProblems(row)]),
    ) as Record<string, RowProblem[]>,
  };
  const invalid =
    problems.employee ||
    problems.month ||
    problems.base ||
    Object.values(problems.rows).some((list) => list.length > 0);

  /** The first field to fix, in screen order. */
  function firstProblem(): string | null {
    if (problems.employee) return 'pp-employee';
    if (problems.month) return 'pp-month';
    if (problems.base) return 'pp-base';
    for (const row of [...lists.additions, ...lists.deductions]) {
      const found = problems.rows[row.key] ?? [];
      if (found.some((p) => p !== 'amount')) return `pp-${row.key}-label`;
      if (found.includes('amount')) return `pp-${row.key}-amount`;
    }
    return null;
  }

  async function preview(e?: FormEvent) {
    e?.preventDefault();
    if (busyRef.current) return;
    if (invalid || !employee || base === null) {
      // Inline errors block the request; a result already shown stays, marked out of date.
      setChecked(true);
      setStale(true);
      focusAfterRender.current = firstProblem();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setChecked(false);
    setFailure(null);
    const sent = version.current;
    const chosen = employee;
    const body: PreviewInput = {
      employeeId: chosen.id,
      month,
      base,
      additions: toAdjustments(lists.additions),
      deductions: toAdjustments(lists.deductions),
    };
    try {
      const res = await api<Preview>('hr/payroll/preview', body);
      setShown({ preview: res.data, employee: chosen });
      // An edit made while the request was out leaves the new figures already out of date.
      setStale(version.current !== sent);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401) return; // The session ended; the workspace shows sign-in.
      // An answer about inputs that have since changed is ignored like a late success: the
      // figures stay, marked stale by the edit, with no message about inputs that are gone.
      if (version.current !== sent) {
        setStale(true);
        return;
      }
      if (status === 400 || status === 404 || status === 403) {
        setShown(null);
        setFailure(status === 400 ? 'invalid' : status === 404 ? 'notFound' : 'forbidden');
      } else {
        // 429, 5xx (and anything else the server answers) vs. no answer at all (status 0).
        setStale(true);
        setFailure(status === 0 ? 'network' : 'server');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const result = shown?.preview ?? null;
  const isStale = shown !== null && stale;
  const meterTotal = result ? result.base + result.totalAdditions + result.totalDeductions : 0;
  const share = (value: number) => `${meterTotal > 0 ? (value / meterTotal) * 100 : 0}%`;
  const fieldError = (id: string, show: boolean, text: string) =>
    show ? (
      <p id={id} className="ppErr">
        {text}
      </p>
    ) : null;

  const message = failure ? L.failure(failure) : null;
  const goLabel = busy ? L.previewing : L.preview;

  return (
    <section className="pp" aria-busy={busy}>
      <div className="flex head">
        <div className="grow">
          <h1>{L.title}</h1>
          <p>{L.intro}</p>
        </div>
      </div>

      <form className="ppSplit" onSubmit={preview} noValidate>
        <div className="ppCol">
          <div className="box ppCard">
            <h2 className="ppCardHead">
              <span className="ppStep" aria-hidden="true">
                1
              </span>
              {L.stepEmployee}
            </h2>
            <div className="ppTwo">
              <div className="ppField">
                <label htmlFor="pp-employee">
                  {L.employee}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </label>
                <EmployeePicker
                  id="pp-employee"
                  value={employee}
                  required
                  placeholder={L.employeePlaceholder}
                  searchPlaceholder={L.employeeSearch}
                  onChange={(next) => {
                    if (next.id === employee?.id) return;
                    setEmployee(next);
                    edited();
                  }}
                />
                {fieldError('pp-employee-error', checked && problems.employee, L.employeeMissing)}
              </div>
              <div className="ppField">
                <label htmlFor="pp-month">
                  {L.month}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </label>
                <MonthPicker
                  id="pp-month"
                  value={month}
                  required
                  placeholder={L.monthPlaceholder}
                  onChange={(next) => {
                    if (next === month) return;
                    setMonth(next);
                    edited();
                  }}
                />
                {fieldError('pp-month-error', checked && problems.month, L.monthMissing)}
              </div>
            </div>
          </div>

          <div className="box ppCard">
            <h2 className="ppCardHead">
              <span className="ppStep" aria-hidden="true">
                2
              </span>
              {L.stepBase}
            </h2>
            <div className="ppField">
              <label htmlFor="pp-base">
                {L.base}
                <span aria-hidden="true" className="req">
                  *
                </span>
              </label>
              <MoneyInput
                id="pp-base"
                value={base}
                required
                placeholder={L.basePlaceholder}
                ariaInvalid={checked && problems.base}
                ariaDescribedBy={checked && problems.base ? 'pp-base-error' : undefined}
                onChange={(next) => {
                  setBase(next);
                  edited();
                }}
              />
              {fieldError('pp-base-error', checked && problems.base, L.baseMissing)}
            </div>
          </div>

          {(['additions', 'deductions'] as const).map((kind, i) => (
            <AdjustmentList
              key={kind}
              kind={kind}
              step={i + 3}
              rows={lists[kind]}
              problems={problems.rows}
              showProblems={checked}
              onAdd={() => addRow(kind)}
              onRemove={(index) => removeRow(kind, index)}
              onChange={(index, patch) =>
                changeRows(kind, (rows) =>
                  rows.map((row, at) => (at === index ? { ...row, ...patch } : row)),
                )
              }
            />
          ))}
        </div>

        <section className="box ppSummary" aria-labelledby="pp-summary-title">
          <h2 id="pp-summary-title" className="ppSumTitle">
            {L.summary}
          </h2>
          <p className="ppSumFor">
            {shown ? (
              <>
                <bdi className="words">{shown.employee.fullName}</bdi> ·{' '}
                {monthName(shown.preview.month, ar)}
              </>
            ) : (
              L.summaryEmpty
            )}
          </p>
          {isStale ? (
            <p role="status" className="ppStale">
              {L.stale}
            </p>
          ) : null}
          {message ? (
            <p role="alert" className="ppAlert">
              {message}
            </p>
          ) : null}
          {checked && invalid ? <p className="ppErr ppFix">{L.fixRows}</p> : null}
          <div className="ppFigures" data-stale={isStale || undefined}>
            <dl className="ppEq">
              <div data-line="base">
                <dt>{L.baseLine}</dt>
                <dd>
                  <Money value={result?.base} />
                </dd>
              </div>
              <div data-line="additions">
                <dt>{L.additionsLine}</dt>
                <dd className="ppPlus">
                  <span dir="ltr" className="ppSigned">
                    <span aria-hidden="true">+</span>
                    <Money value={result?.totalAdditions} />
                  </span>
                </dd>
              </div>
              <div data-line="deductions">
                <dt>{L.deductionsLine}</dt>
                <dd className="ppMinus">
                  <span dir="ltr" className="ppSigned">
                    <span aria-hidden="true">−</span>
                    <Money value={result?.totalDeductions} />
                  </span>
                </dd>
              </div>
            </dl>
            <div className="ppMeter" aria-hidden="true">
              {result ? (
                <>
                  <span className="ppMeterBase" style={{ width: share(result.base) }} />
                  <span className="ppMeterAdd" style={{ width: share(result.totalAdditions) }} />
                  <span className="ppMeterDed" style={{ width: share(result.totalDeductions) }} />
                </>
              ) : null}
            </div>
            <p className="ppNetLabel">{L.net}</p>
            <div className="ppNet" data-line="net" data-size={sizeFor(result?.net)}>
              <Money value={result?.net} />
            </div>
          </div>
          <button type="submit" className="primary ppGo" disabled={busy}>
            {goLabel}
          </button>
        </section>

        <div className="ppBar">
          {/* The summary card above carries the same net for screen readers at every width. */}
          <div className="ppBarNet" aria-hidden="true">
            <span className="ppBarLabel">{L.net}</span>
            <span
              className="ppNet"
              data-line="net"
              data-size={sizeFor(result?.net)}
              data-stale={isStale || undefined}
            >
              <Money value={result?.net} />
            </span>
            {message || isStale ? (
              <span className="ppBarNote" aria-hidden="true">
                {message ?? L.staleShort}
              </span>
            ) : null}
          </div>
          <button type="submit" className="primary ppGo" disabled={busy} aria-label={L.preview}>
            {busy ? L.previewing : L.previewShort}
          </button>
        </div>
      </form>
    </section>
  );
}

function AdjustmentList({
  kind,
  step,
  rows,
  problems,
  showProblems,
  onAdd,
  onRemove,
  onChange,
}: {
  kind: ListKind;
  step: number;
  rows: Row[];
  problems: Record<string, RowProblem[]>;
  showProblems: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onChange: (index: number, patch: Partial<Omit<Row, 'key'>>) => void;
}) {
  const L = usePayrollLabels();
  const text = L.list(kind);
  const full = rows.length >= MAX_ROWS;
  return (
    <div className={'box ppCard ' + (kind === 'additions' ? 'ppAdditions' : 'ppDeductions')}>
      <h2 className="ppCardHead">
        <span className="ppStep" aria-hidden="true">
          {step}
        </span>
        <span className="grow">{text.title}</span>
        <span className="ppCountAll mono">
          {rows.length}/{MAX_ROWS}
        </span>
      </h2>
      {rows.length ? (
        <div className="ppLines">
          <div className="ppLineHead" aria-hidden="true">
            <span>
              {L.columnLabel}
              <span aria-hidden="true" className="req">
                *
              </span>
            </span>
            <span>
              {L.columnAmount}
              <span aria-hidden="true" className="req">
                *
              </span>
            </span>
          </div>
          {rows.map((row, index) => {
            const n = index + 1;
            const found = showProblems ? (problems[row.key] ?? []) : [];
            const labelProblem = found.find((p) => p !== 'amount');
            const amountProblem = found.includes('amount');
            const labelErrorId = `pp-${row.key}-label-error`;
            const amountErrorId = `pp-${row.key}-amount-error`;
            const used = length(row.label.trim());
            return (
              <div className="ppRow" key={row.key} data-row={kind}>
                <div className="ppRowLabel" data-near={used > MAX_LABEL - 10 || undefined}>
                  <input
                    id={`pp-${row.key}-label`}
                    type="text"
                    autoComplete="off"
                    aria-required="true"
                    aria-label={text.rowLabel(n)}
                    aria-invalid={labelProblem ? true : undefined}
                    aria-describedby={labelProblem ? labelErrorId : `pp-${row.key}-count`}
                    placeholder={text.labelPlaceholder}
                    value={row.label}
                    onChange={(e) => onChange(index, { label: e.target.value })}
                  />
                  <span
                    id={`pp-${row.key}-count`}
                    className="ppCount mono"
                    data-over={used > MAX_LABEL || undefined}
                  >
                    {used}/{MAX_LABEL}
                  </span>
                </div>
                <MoneyInput
                  id={`pp-${row.key}-amount`}
                  value={row.amount}
                  currency={false}
                  ariaLabel={text.rowAmount(n)}
                  ariaInvalid={amountProblem}
                  ariaDescribedBy={amountProblem ? amountErrorId : undefined}
                  placeholder={L.amountPlaceholder}
                  onChange={(next) => onChange(index, { amount: next })}
                />
                <button
                  id={`pp-${row.key}-remove`}
                  type="button"
                  className="ppRemove"
                  aria-label={text.remove(n)}
                  onClick={() => onRemove(index)}
                >
                  <Icon name="close" />
                </button>
                {labelProblem || amountProblem ? (
                  <div className="ppRowErrs">
                    {labelProblem ? (
                      <p id={labelErrorId} className="ppErr">
                        {L.rowProblem(labelProblem)}
                      </p>
                    ) : null}
                    {amountProblem ? (
                      <p id={amountErrorId} className="ppErr">
                        {L.rowProblem('amount')}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="ppNone">{text.none}</p>
      )}
      <div className="ppAddRow">
        <button
          id={`pp-${kind}-add`}
          type="button"
          className="ppAdd"
          disabled={full}
          aria-describedby={full ? `pp-${kind}-limit` : undefined}
          onClick={onAdd}
        >
          <Icon name="plus" />
          {text.add}
        </button>
        {full ? (
          <span id={`pp-${kind}-limit`} className="ppLimit">
            {L.rowLimit}
          </span>
        ) : null}
      </div>
    </div>
  );
}
