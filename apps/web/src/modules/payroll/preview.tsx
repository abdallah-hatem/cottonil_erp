'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  formatAmount,
  payBaseMax,
  payLinesMax,
  type Adjustment,
  type PayItemType,
  type PayrollEmployeeOption,
  type Preview,
  type PreviewInput,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { EmployeePicker } from '@/shared/employee-picker';
import { Icon } from '@/shared/icon';
import { ListPicker } from '@/shared/list-picker';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { MonthPicker } from '@/shared/month-picker';
import { kindOf, usePayrollLabels, type Failure, type ListKind, type RowProblem } from './labels';

/*
 * Pay preview · Option B (Split Calculator). Numbered input cards beside a sticky summary; on
 * phones the summary's net and the Preview button ride in a sticky bottom bar. Every figure shown
 * comes from `POST /hr/payroll/preview` — the browser never adds anything up. Inputs live only in
 * this component's state (no URL, storage or telemetry), so a reload, leaving the page or switching
 * language starts empty (§3 "the preview keeps nothing").
 */

/** Rows per list, the same cap the API enforces (§3). */
export const MAX_ROWS = payLinesMax;

/** One line: a type chosen from the additions and deductions list (§4) and an amount. */
interface Row {
  key: string;
  type: PayItemType | null;
  amount: number | null;
}

/**
 * Whether a kind has shown types to choose from (§4). Until it is known the Add button waits; with
 * none it explains that payroll adds types first. A failed check leaves Add on: the picker then
 * shows its own retry.
 */
type Availability = 'loading' | 'none' | 'some' | 'failed';

interface Shown {
  preview: Preview;
  employee: PayrollEmployeeOption;
}

function rowProblems(row: Row): RowProblem[] {
  const problems: RowProblem[] = [];
  if (!row.type) problems.push('type');
  if (row.amount === null) problems.push('amount');
  return problems;
}

function toAdjustments(rows: Row[]): Adjustment[] {
  return rows.map((row) => ({ typeId: row.type?.id ?? '', amount: row.amount ?? 0 }));
}

/**
 * The amount after choosing `next` on a row (§4): its default fills the amount when the amount is
 * empty or still the previous type's default; a type with no default then leaves it empty. An
 * amount the person typed is kept.
 */
export function amountAfterChoosing(row: Pick<Row, 'type' | 'amount'>, next: PayItemType) {
  const untouched = row.amount === null || row.amount === (row.type?.defaultAmount ?? null);
  return untouched ? next.defaultAmount : row.amount;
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
  // The server refused the month as before this employee started (§3). It never says when they did,
  // so the message stays until the month or the employee changes, or the next Preview answers.
  const [monthRefused, setMonthRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState<Record<ListKind, Availability>>({
    additions: 'loading',
    deductions: 'loading',
  });
  // Where the keyboard goes once the edit an event handler just made has rendered (a new row's
  // label, the next remove button, the first field to fix). A new object each time, so asking for
  // the same field twice (Preview pressed again, nothing fixed) moves the keyboard again.
  const [goTo, setGoTo] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (goTo) document.getElementById(goTo.id)?.focus();
  }, [goTo]);

  // Each kind's shown types, loaded once: the line pickers filter them in the browser, so a
  // hundred lines never send a hundred searches (the API allows 120 requests a minute).
  const [types, setTypes] = useState<Record<ListKind, PayItemType[] | null>>({
    additions: null,
    deductions: null,
  });
  useEffect(() => {
    const controller = new AbortController();
    for (const kind of ['additions', 'deductions'] as const)
      api<PayItemType[]>(`hr/payroll/item-types?kind=${kindOf(kind)}`, undefined, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          const list = Array.isArray(res.data) ? res.data : [];
          setTypes((current) => ({ ...current, [kind]: list }));
          setAvailable((current) => ({ ...current, [kind]: list.length > 0 ? 'some' : 'none' }));
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setAvailable((current) => ({ ...current, [kind]: 'failed' }));
        });
    return () => controller.abort();
  }, []);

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
      rows.length >= MAX_ROWS ? rows : [...rows, { key, type: null, amount: null }],
    );
    setGoTo({ id: `pp-${key}-type` });
  }

  function removeRow(kind: ListKind, index: number) {
    const rows = lists[kind];
    changeRows(kind, (current) => current.filter((_, i) => i !== index));
    // Keep the keyboard in the list: the next row's remove button, else the add button.
    const next = rows[index + 1] ?? rows[index - 1];
    setGoTo({ id: next ? `pp-${next.key}-remove` : `pp-${kind}-add` });
  }

  const problems = {
    employee: employee === null,
    month: month === '',
    base: base === null || base < 1 || base > payBaseMax,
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
      if (found.includes('type')) return `pp-${row.key}-type`;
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
      const id = firstProblem();
      if (id) setGoTo({ id });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setChecked(false);
    setFailure(null);
    setMonthRefused(false);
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
        const code = err instanceof ApiError ? (err.code ?? '') : '';
        if (code === 'MONTH_BEFORE_START') {
          setMonthRefused(true);
          setGoTo({ id: 'pp-month' });
          return;
        }
        setFailure(
          status === 400
            ? code.startsWith('PAY_ITEM_TYPE_')
              ? 'type'
              : 'invalid'
            : status === 404
              ? 'notFound'
              : 'forbidden',
        );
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

  const monthError =
    checked && problems.month ? L.monthMissing : monthRefused ? L.monthBeforeStart : null;
  const message = failure ? L.failure(failure) : null;
  const goLabel = busy ? L.previewing : L.preview;

  return (
    <section className="pp" aria-busy={busy}>
      <div className="flex head">
        <div className="grow">
          <h1>{L.title}</h1>
          <p>{L.intro}</p>
        </div>
        {/* Phones have no sidebar: the preview links to the types its lines choose from. */}
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/payroll/item-types'}>
          <Icon name="filters" />
          {L.typesScreen}
        </Link>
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
              <div className="ppField" data-invalid={(checked && problems.employee) || undefined}>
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
                  ariaDescribedBy={checked && problems.employee ? 'pp-employee-error' : undefined}
                  placeholder={L.employeePlaceholder}
                  searchPlaceholder={L.employeeSearch}
                  onChange={(next) => {
                    if (next.id === employee?.id) return;
                    setEmployee(next);
                    setMonthRefused(false);
                    edited();
                  }}
                />
                {fieldError('pp-employee-error', checked && problems.employee, L.employeeMissing)}
              </div>
              <div className="ppField" data-invalid={monthError !== null || undefined}>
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
                  ariaDescribedBy={monthError ? 'pp-month-error' : undefined}
                  onChange={(next) => {
                    if (next === month) return;
                    setMonth(next);
                    setMonthRefused(false);
                    edited();
                  }}
                />
                {fieldError('pp-month-error', monthError !== null, monthError ?? '')}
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
              {fieldError(
                'pp-base-error',
                checked && problems.base,
                base === null ? L.baseMissing : L.baseOutOfRange,
              )}
            </div>
          </div>

          {(['additions', 'deductions'] as const).map((kind, i) => (
            <AdjustmentList
              key={kind}
              kind={kind}
              step={i + 3}
              rows={lists[kind]}
              available={available[kind]}
              types={types[kind] ?? undefined}
              problems={problems.rows}
              showProblems={checked}
              onAdd={() => addRow(kind)}
              onRemove={(index) => removeRow(kind, index)}
              onChoose={(index, next) => {
                if (lists[kind][index]?.type?.id === next.id) return;
                changeRows(kind, (rows) =>
                  rows.map((row, at) =>
                    at === index
                      ? { ...row, type: next, amount: amountAfterChoosing(row, next) }
                      : row,
                  ),
                );
              }}
              onAmount={(index, amount) =>
                changeRows(kind, (rows) =>
                  rows.map((row, at) => (at === index ? { ...row, amount } : row)),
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
          {(checked && invalid) || monthRefused ? <p className="ppErr ppFix">{L.fixRows}</p> : null}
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
  available,
  types,
  problems,
  showProblems,
  onAdd,
  onRemove,
  onChoose,
  onAmount,
}: {
  kind: ListKind;
  step: number;
  rows: Row[];
  available: Availability;
  /** The kind's shown types once loaded; until then (or if loading failed) the pickers search the server. */
  types?: readonly PayItemType[];
  problems: Record<string, RowProblem[]>;
  showProblems: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onChoose: (index: number, next: PayItemType) => void;
  onAmount: (index: number, amount: number | null) => void;
}) {
  const L = usePayrollLabels();
  const text = L.list(kind);
  const full = rows.length >= MAX_ROWS;
  const none = available === 'none';
  const typesLink = (
    <Link href={'/' + (L.ar ? 'ar' : 'en') + '/payroll/item-types'}>{L.typesScreen}</Link>
  );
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
              {L.columnType}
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
            const typeProblem = found.includes('type');
            const amountProblem = found.includes('amount');
            const typeErrorId = `pp-${row.key}-type-error`;
            const amountErrorId = `pp-${row.key}-amount-error`;
            return (
              <div className="ppRow" key={row.key} data-row={kind}>
                {/* Phones stack a line's fields, so each carries its own label there. */}
                <span className="ppRowLabel" data-field="type" aria-hidden="true">
                  {L.columnType}
                  <span className="req">*</span>
                </span>
                <div className="ppRowType" data-invalid={typeProblem || undefined}>
                  <ListPicker<PayItemType>
                    id={`pp-${row.key}-type`}
                    path={`hr/payroll/item-types?kind=${kindOf(kind)}`}
                    items={types}
                    value={row.type}
                    ariaLabel={text.rowType(n)}
                    placeholder={text.typePlaceholder}
                    searchPlaceholder={text.typeSearch}
                    copy={{
                      failed: text.failed,
                      noMatch: text.noMatch,
                      emptyTitle: text.noTypes,
                      emptyBody: (
                        <>
                          {text.noTypesNote} {typesLink}.
                        </>
                      ),
                    }}
                    onChange={(next) => onChoose(index, next)}
                  />
                </div>
                {typeProblem ? (
                  <p id={typeErrorId} className="ppErr" data-field="type">
                    {L.rowProblem('type')}
                  </p>
                ) : null}
                <span className="ppRowLabel" data-field="amount" aria-hidden="true">
                  {L.columnAmount}
                  <span className="req">*</span>
                </span>
                <MoneyInput
                  id={`pp-${row.key}-amount`}
                  className="ppRowAmount"
                  value={row.amount}
                  currency={false}
                  ariaLabel={text.rowAmount(n)}
                  ariaInvalid={amountProblem}
                  ariaDescribedBy={amountProblem ? amountErrorId : undefined}
                  placeholder={L.amountPlaceholder}
                  onChange={(next) => onAmount(index, next)}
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
                {amountProblem ? (
                  <p id={amountErrorId} className="ppErr" data-field="amount">
                    {L.rowProblem('amount')}
                  </p>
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
          disabled={full || none || available === 'loading'}
          aria-busy={available === 'loading' || undefined}
          aria-describedby={full ? `pp-${kind}-limit` : none ? `pp-${kind}-none` : undefined}
          onClick={onAdd}
        >
          <Icon name="plus" />
          {text.add}
        </button>
        {full ? (
          <span id={`pp-${kind}-limit`} className="ppLimit">
            {L.rowLimit}
          </span>
        ) : none ? (
          <span id={`pp-${kind}-none`} className="ppLimit ppNoTypes">
            {text.noTypes} {text.noTypesNote} {typesLink}.
          </span>
        ) : null}
      </div>
    </div>
  );
}
