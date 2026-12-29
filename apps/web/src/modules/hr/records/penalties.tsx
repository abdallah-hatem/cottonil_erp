'use client';
import { useEffect, useState } from 'react';
import {
  actionsWithDays,
  penaltyActions,
  violationLevelsProblem,
  VIOLATION_LEVELS_MAX,
  type PayrollEmployeeOption,
  type Penalty,
  type PenaltyAction,
  type Violation,
  type ViolationLevel,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { EmployeePicker } from '@/shared/employee-picker';
import { Field, FormDialog, NumberInput } from '@/shared/form-dialog';
import { daysText, today } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { ListManager, type ListForm } from '@/shared/list-manager';
import { localName, useText } from '@/shared/locale';
import type { NamesFieldProps } from '@/shared/names-dialog';
import { Choice } from '@/shared/select';
import { errorCode, useData } from '@/shared/use-data';
import { useRecordText } from './labels';
import { RecordsScreen } from './records';

/** HR → Penalties: each record takes the level its repeats reach under the violation's rules. */
export function Penalties() {
  const { t, ar } = useText();
  const words = useRecordText();
  return (
    <RecordsScreen<Penalty>
      path="hr/penalties"
      title={t('Penalties', 'الجزاءات')}
      description={t(
        'Record a violation; its level follows how many times it was approved before inside the repetition window. Approved day deductions and suspensions come off that month’s pay.',
        'سجّل المخالفة؛ يتحدد مستواها بعدد مرات اعتمادها سابقًا خلال فترة التكرار. يُخصم من أجر الشهر ما يُعتمد من خصم أيام أو إيقاف.',
      )}
      addLabel={t('Record penalty', 'تسجيل جزاء')}
      rulesHref="/hr/violations"
      rulesLabel={t('Penalty rules', 'لائحة الجزاءات')}
      emptyText={t('No penalties were recorded this month.', 'لم تُسجّل جزاءات هذا الشهر.')}
      columns={[
        {
          header: t('Violation', 'المخالفة'),
          cell: (row) => <bdi className="words">{localName(row.violation, ar)}</bdi>,
        },
        {
          header: t('Penalty', 'الجزاء'),
          cell: (row) => (
            <>
              <span className="prName">{words.actions[row.action]}</span>
              <span className="prSub">
                {words.level(row.level)}
                {row.days ? ` · ${daysText(row.days, ar)}` : ''}
              </span>
            </>
          ),
        },
      ]}
      newDialog={(props) => <NewPenalty {...props} />}
    />
  );
}

function NewPenalty({
  month,
  onClose,
  onSaved,
}: {
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, ar } = useText();
  const words = useRecordText();
  const violations = useData<Violation[]>('hr/violations');
  const [employee, setEmployee] = useState<PayrollEmployeeOption | null>(null);
  const [violationId, setViolationId] = useState('');
  const [date, setDate] = useState(today().startsWith(month) ? today() : `${month}-01`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The level the penalty would get, for the employee, violation and date it was asked for.
  const [answer, setAnswer] = useState<{ key: string; level: ViolationLevel } | null>(null);
  const key = employee && violationId && date ? `${employee.id}|${violationId}|${date}` : null;
  const level = answer && answer.key === key ? answer.level : null;

  useEffect(() => {
    if (!key) return;
    const [employeeId, chosen, day] = key.split('|') as [string, string, string];
    const controller = new AbortController();
    const q = new URLSearchParams({ employeeId, violationId: chosen, date: day });
    api<ViolationLevel>(`hr/penalties/level?${q}`, undefined, controller.signal)
      .then((res) => setAnswer({ key, level: res.data }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [key]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api('hr/penalties', {
        employeeId: employee!.id,
        violationId,
        date,
        note: note.trim() || null,
      });
      onSaved();
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'MONTH_LOCKED'
          ? t(
              'Payroll approved that month: no new records.',
              'اعتمد قسم الرواتب ذلك الشهر: لا سجلات جديدة.',
            )
          : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }

  const options = (violations.data ?? []).map((v) => [v.id, localName(v, ar)] as const);
  return (
    <FormDialog
      title={t('Record penalty', 'تسجيل جزاء')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={!!employee && !!violationId && !!date}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Record', 'تسجيل')}
    >
      <Field label={t('Employee', 'الموظف')} htmlFor="pn-employee">
        <EmployeePicker
          id="pn-employee"
          path="hr/employees/options"
          value={employee}
          onChange={setEmployee}
          placeholder={t('Choose an employee', 'اختر موظفًا')}
          searchPlaceholder={t('Name or code, like EMP-1001', 'الاسم أو الكود، مثل EMP-1001')}
        />
      </Field>
      <Field label={t('Violation', 'المخالفة')}>
        {options.length ? (
          <Choice
            label={t('Violation', 'المخالفة')}
            value={violationId}
            onChange={setViolationId}
            options={[['', t('Choose a violation', 'اختر مخالفة')], ...options]}
          />
        ) : (
          <p className="ptNote">
            {violations.failed
              ? t('Could not load the violations.', 'تعذر تحميل المخالفات.')
              : t(
                  'Add violations on Penalty rules first.',
                  'أضف المخالفات من لائحة الجزاءات أولًا.',
                )}
          </p>
        )}
      </Field>
      <Field label={t('Date of the violation', 'تاريخ المخالفة')} htmlFor="pn-date">
        <DatePicker
          id="pn-date"
          value={date}
          onChange={setDate}
          placeholder={t('Choose a date', 'اختر تاريخًا')}
        />
      </Field>
      {level ? (
        <p className="prNotice" role="status">
          <Icon name="alert" />
          {words.level(level.level)}: {words.actions[level.action]}
          {level.days ? ` · ${daysText(level.days, ar)}` : ''}
        </p>
      ) : null}
      <Field label={t('Note (optional)', 'ملاحظة (اختياري)')} htmlFor="pn-note">
        <textarea
          id="pn-note"
          placeholder={t('Absent on Sunday without notice', 'غياب يوم الأحد دون إخطار')}
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

// ── Penalty rules ───────────────────────────────────────────────────────────

interface ViolationValue {
  nameEn: string;
  nameAr: string;
  note: string;
  levels: ViolationLevel[];
}

/** HR → Penalty rules: each violation and what its 1st…5th occurrence costs. */
export function Violations() {
  const { t } = useText();
  const words = useRecordText();
  const { ar } = useText();
  const form: ListForm<Violation, ViolationValue> = {
    blank: {
      nameEn: '',
      nameAr: '',
      note: '',
      levels: [{ level: 1, action: 'WARNING', days: null }],
    },
    fromItem: (item) => ({
      nameEn: item.nameEn,
      nameAr: item.nameAr,
      note: item.note ?? '',
      levels: item.levels,
    }),
    fields: {
      after: (props) => <LevelsField {...props} />,
      valid: (value) => violationLevelsProblem(value.levels) === null,
    },
    body: ({ note, ...rest }) => ({ ...rest, note: note.trim() || null }),
  };
  return (
    <ListManager<Violation, ViolationValue>
      path="hr/violations"
      code="VIOLATION"
      form={form}
      columns={{
        trailing: [
          {
            key: 'levels',
            header: t('Penalty by occurrence', 'الجزاء حسب التكرار'),
            cell: (item) => (
              <ol className="prLevels">
                {item.levels.map((l) => (
                  <li key={l.level}>
                    {words.actions[l.action]}
                    {l.days ? ` (${daysText(l.days, ar)})` : ''}
                  </li>
                ))}
              </ol>
            ),
          },
        ],
      }}
      copy={{
        title: t('Penalty rules', 'لائحة الجزاءات'),
        description: t(
          'The violations HR records and the penalty for each repeat, after the Labour Law’s scale. A repeat inside the repetition window (Attendance rules) takes the next level; after the last, the last level repeats.',
          'المخالفات التي تسجلها الموارد البشرية وجزاء كل تكرار وفق قانون العمل. التكرار خلال فترة التكرار (قواعد الحضور) ينقل إلى المستوى التالي؛ وبعد آخر مستوى يتكرر الأخير.',
        ),
        add: t('Add violation', 'إضافة مخالفة'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search violations', 'البحث في المخالفات'),
        searchPlaceholder: t('Name, like Absence', 'الاسم، مثل الغياب'),
        noMatch: t('No matching violations', 'لا توجد مخالفات مطابقة'),
        emptyTitle: t('No violations yet', 'لا توجد مخالفات بعد'),
        emptyBody: t(
          'Add the first violation so HR can record penalties.',
          'أضف أول مخالفة لتتمكن الموارد البشرية من تسجيل الجزاءات.',
        ),
        taken: t('Another violation already has this name.', 'توجد مخالفة أخرى بهذا الاسم.'),
        placeholders: { en: 'Unexcused absence', ar: 'الغياب بدون إذن' },
        failed: t('Could not load the violations.', 'تعذر تحميل المخالفات.'),
      }}
    />
  );
}

function LevelsField({ value, set, disabled, id }: NamesFieldProps<ViolationValue>) {
  const { t } = useText();
  return (
    <>
      <div className="nhField">
        <label htmlFor={`${id}-note`}>{t('Note (optional)', 'ملاحظة (اختياري)')}</label>
        <input
          id={`${id}-note`}
          placeholder={t('Doubles on repeat', 'يتضاعف عند التكرار')}
          value={value.note}
          maxLength={500}
          disabled={disabled}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      <ScaleEditor
        levels={value.levels}
        disabled={disabled}
        onChange={(levels) => set({ levels })}
      />
    </>
  );
}

/** A violation's penalty for its 1st…5th occurrence: the default rules and each level's own. */
export function ScaleEditor({
  levels,
  onChange,
  disabled,
}: {
  levels: ViolationLevel[];
  onChange: (levels: ViolationLevel[]) => void;
  disabled?: boolean;
}) {
  const { t } = useText();
  const words = useRecordText();
  const change = (index: number, patch: Partial<ViolationLevel>) =>
    onChange(levels.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  return (
    <fieldset className="prLevelSet">
      <legend>{t('Penalty by occurrence', 'الجزاء حسب التكرار')}</legend>
      {levels.map((l, index) => (
        <div key={l.level} className="prLevelRow">
          <span className="prLevelName">{words.level(l.level)}</span>
          <Choice<PenaltyAction>
            label={words.level(l.level)}
            value={l.action}
            onChange={(action) =>
              change(index, {
                action,
                days: actionsWithDays.includes(action) ? (l.days ?? 1) : null,
              })
            }
            options={penaltyActions.map((a) => [a, words.actions[a]] as const)}
          />
          {actionsWithDays.includes(l.action) ? (
            <NumberInput
              ariaLabel={t(`Days for the ${words.level(l.level)}`, `أيام ${words.level(l.level)}`)}
              value={l.days}
              step={0.25}
              max={30}
              disabled={disabled}
              onChange={(days) => change(index, { days })}
            />
          ) : (
            <span />
          )}
        </div>
      ))}
      <div className="flex">
        <button
          type="button"
          disabled={disabled || levels.length >= VIOLATION_LEVELS_MAX}
          onClick={() =>
            onChange([...levels, { level: levels.length + 1, action: 'DEDUCT_DAYS', days: 1 }])
          }
        >
          <Icon name="plus" />
          {t('Add an occurrence', 'إضافة تكرار')}
        </button>
        <button
          type="button"
          className="prDanger"
          disabled={disabled || levels.length <= 1}
          onClick={() => onChange(levels.slice(0, -1))}
        >
          <Icon name="trash" />
          {t('Remove the last', 'حذف الأخير')}
        </button>
      </div>
      <p className="ptNote">
        {t(
          'Labour Law 12/2003 caps a deduction at 5 days a month; a deduction or suspension needs its days.',
          'يحدد قانون العمل 12 لسنة 2003 الخصم بحد أقصى 5 أيام شهريًا؛ ويلزم الخصم أو الإيقاف عدد أيام.',
        )}
      </p>
    </fieldset>
  );
}
