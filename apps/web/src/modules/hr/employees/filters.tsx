import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  blankRule,
  cleanRule,
  conditions,
  directoryFields,
  maxRules,
  typedQuery,
  validRule,
  type Condition,
  type DirectoryFilters,
  type EmployeeField,
  type EmployeeRule,
  type ListItem,
} from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { Choice } from '@/shared/select';
import { DatePicker } from '@/shared/date-picker';
import { ListPicker } from '@/shared/list-picker';
import { SearchBox } from '@/shared/search-box';
import { useLabels } from './labels';
import { departmentsPath, useDepartments } from './use-departments';

function rule(field: EmployeeField, condition: Condition = conditions(field)[0]): EmployeeRule {
  return {
    field,
    condition,
    values: field === 'status' ? ['started'] : condition === 'between' ? ['', ''] : [''],
  };
}
/** What the form shows for an applied search: its filters, or a first one on the name. */
function draftOf({ q, match, rules }: DirectoryFilters): DirectoryFilters {
  const shown = rules.map((r) =>
    r.condition === 'oneOf' ? { ...r, values: [r.values.join(', ')] } : r,
  );
  return { q, match, rules: shown.length ? shown : [rule('fullName', 'contains')] };
}
/** The boxes of a refused filter that are wrong: those that fail alone, or every one of them. */
function wrongValues({ field, condition, values }: EmployeeRule) {
  if (condition === 'oneOf') return [0];
  const all = values.map((_, i) => i);
  const alone = all.filter((i) => !validRule({ field, condition: 'equals', values: [values[i]] }));
  return alone.length ? alone : all;
}

/** Picks the filter's department from the list (§1), hidden ones included and marked. */
function DepartmentValue({
  id,
  list,
  onChange,
}: {
  id: string;
  list: readonly ListItem[] | null | undefined;
  onChange: (id: string) => void;
}) {
  const { t, ar, fields } = useLabels();
  // Known without the list too: when it could not load, the picker searches the server instead.
  const [picked, setPicked] = useState<ListItem | null>(null);
  const value = list?.find((d) => d.id === id) ?? (picked?.id === id ? picked : null);
  return (
    <ListPicker<ListItem>
      path={departmentsPath}
      items={list ?? undefined}
      value={value}
      onChange={(next) => {
        setPicked(next);
        onChange(next.id);
      }}
      ariaLabel={fields.departmentId}
      placeholder={
        !id
          ? t('Choose a department', 'اختر القسم')
          : list === undefined
            ? t('Loading…', 'جار التحميل…')
            : t('Unknown department', 'قسم غير معروف')
      }
      searchPlaceholder={t('Name, like Sewing', 'الاسم، مثل الخياطة')}
      copy={{
        failed: t('Could not load departments.', 'تعذر تحميل الأقسام.'),
        noMatch: t('No departments found', 'لم يتم العثور على أقسام'),
        emptyTitle: t('No departments yet', 'لا توجد أقسام بعد'),
        emptyBody: (
          <Link href={'/' + (ar ? 'ar' : 'en') + '/hr/departments'}>
            {t('Open Departments', 'فتح الأقسام')}
          </Link>
        ),
      }}
    />
  );
}

function Filter({
  item,
  wrong,
  error,
  departments,
  update,
  remove,
}: {
  item: EmployeeRule;
  /** The boxes to correct, and what to say under them. */
  wrong: number[];
  error: string | null;
  departments: readonly ListItem[] | null | undefined;
  update: (r: EmployeeRule) => void;
  remove: () => void;
}) {
  const { fields, ops, states, t } = useLabels();
  const { field, condition, values } = item;
  const date = field === 'birthDate' || field === 'startDate';
  const multiple = condition === 'oneOf',
    range = condition === 'between';
  const column = t('Column', 'العمود'),
    operator = t('Condition', 'الشرط');
  const title = multiple
    ? t('Values · comma separated', 'قيم مفصولة بفاصلة')
    : range
      ? date
        ? t('Date range', 'الفترة')
        : t('Range', 'النطاق')
      : t('Value', 'القيمة');
  const box = (index: number) =>
    date ? (
      <DatePicker
        ariaLabel={range ? (index ? t('To', 'إلى') : t('From', 'من')) : title}
        placeholder="2025-01-01"
        ariaInvalid={wrong.includes(index)}
        value={values[index]}
        onChange={(next) =>
          update({ ...item, values: values.map((v, i) => (i === index ? next : v)) })
        }
      />
    ) : (
      <input
        type="text"
        aria-label={range ? (index ? t('To', 'إلى') : t('From', 'من')) : title}
        inputMode={!multiple && (field === 'age' || field === 'nationalId') ? 'numeric' : undefined}
        aria-invalid={wrong.includes(index) || undefined}
        maxLength={multiple ? 7550 : 150}
        autoComplete="off"
        value={values[index]}
        placeholder={
          multiple ? t('Separate with commas', 'افصل بفاصلة') : t('Enter a value', 'أدخل قيمة')
        }
        onChange={(e) =>
          update({ ...item, values: values.map((v, i) => (i === index ? e.target.value : v)) })
        }
      />
    );
  const input = (index: number) => (
    <div className="value" data-wrong={wrong.includes(index) || undefined}>
      {box(index)}
    </div>
  );
  return (
    <div className="rule">
      <div className="control">
        <span>{column}</span>
        <div className="field">
          <Icon
            name={
              date
                ? 'calendar'
                : field === 'nationalId'
                  ? 'idCard'
                  : field === 'departmentId'
                    ? 'building'
                    : 'users'
            }
          />
          <Choice
            label={column}
            value={field}
            options={directoryFields.map((f) => [f, fields[f]] as const)}
            onChange={(f) => update(rule(f))}
          />
        </div>
      </div>
      <div className="control">
        <span>{operator}</span>
        <Choice
          label={operator}
          value={condition}
          options={conditions(field).map((c) => [c, ops[c]] as const)}
          onChange={(c) => update(rule(field, c))}
        />
      </div>
      <div className="control">
        <span>{title}</span>
        <div className={range ? 'values range' : 'values'}>
          {range && <b className="from">{t('from', 'من')}</b>}
          {field === 'departmentId' ? (
            <DepartmentValue
              id={values[0]}
              list={departments}
              onChange={(id) => update({ ...item, values: [id] })}
            />
          ) : field === 'status' ? (
            <Choice
              label={title}
              value={values[0]}
              options={Object.entries(states)}
              onChange={(s) => update({ ...item, values: [s] })}
            />
          ) : (
            input(0)
          )}
          {range && (
            <>
              <b>{t('to', 'إلى')}</b>
              {input(1)}
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="fieldError">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        className="remove"
        aria-label={t('Remove filter', 'حذف الشرط')}
        onClick={remove}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
/**
 * The directory's search form (§1): the name or code box, then the filters. Nothing is sent until
 * Search. `applied` is the search on screen; when it changes from elsewhere (Back, a cleared
 * search) the form shows it again, and until then paging leaves what is being typed alone.
 */
export function Filters({
  applied,
  apply,
}: {
  applied: DirectoryFilters;
  apply: (next: DirectoryFilters) => void;
}) {
  const { t } = useLabels();
  const form = useRef<HTMLFormElement>(null);
  const appliedKey = JSON.stringify(applied);
  const [draft, setDraft] = useState(() => draftOf(applied));
  const [seen, setSeen] = useState(appliedKey);
  const [sent, setSent] = useState(appliedKey);
  const [dirty, setDirty] = useState(false);
  const [wrong, setWrong] = useState<{ at: number; values: number[] } | null>(null);
  if (appliedKey !== seen) {
    setSeen(appliedKey);
    setSent(appliedKey);
    if (appliedKey !== sent) {
      setDraft(draftOf(applied));
      setDirty(false);
      setWrong(null);
    }
  }
  const { q, match, rules } = draft;
  const departments = useDepartments(rules.some((r) => r.field === 'departmentId'));
  function edit(next: Partial<DirectoryFilters>) {
    setDraft({ ...draft, ...next });
    setDirty(true);
    if (next.rules) setWrong(null);
  }
  function submit() {
    const at = rules.findIndex((r) => !blankRule(r) && !validRule(cleanRule(r)));
    if (at >= 0) {
      const values = wrongValues(cleanRule(rules[at]));
      setWrong({ at, values });
      const row = form.current?.querySelectorAll('.rule')[at];
      row?.querySelectorAll<HTMLInputElement>('.values input')[values[0]]?.focus();
      return;
    }
    const next = {
      q: typedQuery(q),
      match,
      rules: rules.filter((r) => !blankRule(r)).map(cleanRule),
    };
    setWrong(null);
    setDirty(false);
    setSent(JSON.stringify(next));
    apply(next);
  }
  return (
    <form
      ref={form}
      className="box"
      id="filters"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <SearchBox
        label={t('Search employees', 'البحث عن موظف')}
        placeholder={t('Name or code: EMP-1001', 'الاسم أو الكود: EMP-1001')}
        value={q}
        onChange={(text) => edit({ q: text })}
      />
      <div className="flex filtersHead">
        <div className="cube">
          <Icon name="filters" />
        </div>
        <h2 className="grow">{t('Search filters', 'شروط البحث')}</h2>
        <Choice
          compact
          label={t('Combine conditions', 'دمج الشروط')}
          value={match}
          options={[
            ['all', t('Match all', 'كل الشروط')],
            ['any', t('Match any', 'أي شرط')],
          ]}
          onChange={(m) => edit({ match: m })}
        />
      </div>
      {rules.map((item, i) => (
        <Filter
          key={i}
          item={item}
          wrong={wrong?.at === i ? wrong.values : []}
          error={
            wrong?.at === i
              ? t('Check the values and range in filter ', 'راجع القيم والترتيب في الشرط ') +
                (i + 1)
              : null
          }
          departments={departments}
          update={(r) => edit({ rules: rules.map((old, j) => (i === j ? r : old)) })}
          remove={() => edit({ rules: rules.filter((_, j) => i !== j) })}
        />
      ))}
      <div className="actions flex">
        <button
          type="button"
          className="add"
          disabled={rules.length >= maxRules}
          onClick={() => edit({ rules: [...rules, rule('fullName', 'contains')] })}
        >
          <Icon name="plus" />
          {t('Add filter', 'إضافة شرط')}
        </button>
        <div className="grow" />
        <button
          type="button"
          className="muted"
          onClick={() => edit({ q: '', match: 'all', rules: [] })}
        >
          {t('Clear all', 'مسح الكل')}
        </button>
        <button type="submit" className="primary">
          <Icon name="search" />
          {t('Search', 'بحث')}
        </button>
      </div>
      <div role="status" id="notice">
        {dirty && !wrong
          ? t('Press Search to apply changes', 'اضغط على بحث لتطبيق التغييرات')
          : null}
      </div>
    </form>
  );
}
