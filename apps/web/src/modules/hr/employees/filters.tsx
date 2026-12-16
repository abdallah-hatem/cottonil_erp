import { useState } from 'react';
import {
  CalendarBlank,
  IdentificationCard,
  Users,
  SlidersHorizontal,
  Plus,
  MagnifyingGlass,
  X,
} from '@phosphor-icons/react';
import {
  employeeFields,
  conditions,
  maxRules,
  validRule,
  normalizeValue,
  type EmployeeRule,
  type EmployeeSearch,
  type EmployeeField,
  type Condition,
} from '@cottonil/shared';
import { Choice } from '@/shared/select';
import { DatePicker } from '@/shared/date-picker';
import { useLabels } from './labels';

function rule(field: EmployeeField, condition: Condition = conditions(field)[0]): EmployeeRule {
  return {
    field,
    condition,
    values: field === 'status' ? ['started'] : condition === 'between' ? ['', ''] : [''],
  };
}
function Filter({
  item,
  update,
  remove,
}: {
  item: EmployeeRule;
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
  const input = (index: number) =>
    date ? (
      <DatePicker
        ariaLabel={range ? (index ? t('To', 'إلى') : t('From', 'من')) : title}
        placeholder="2025-01-01"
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
  return (
    <div className="rule">
      <div className="control">
        <span>{column}</span>
        <div className="field">
          {date ? <CalendarBlank /> : field === 'nationalId' ? <IdentificationCard /> : <Users />}
          <Choice
            label={column}
            value={field}
            options={employeeFields.map((f) => [f, fields[f]] as const)}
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
        <div className="values">
          {field === 'status' ? (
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
      </div>
      <button
        type="button"
        className="remove"
        aria-label={t('Remove filter', 'حذف الشرط')}
        onClick={remove}
      >
        <X />
      </button>
    </div>
  );
}
export function Filters({ apply }: { apply: (query: EmployeeSearch) => void }) {
  const { t } = useLabels();
  const [items, setItems] = useState([rule('nationalId', 'startsWith')]);
  const [match, setMatch] = useState<EmployeeSearch['match']>('all');
  const [dirty, setDirty] = useState(false);
  const [invalid, setInvalid] = useState(-1);
  function edit(next: EmployeeRule[]) {
    setItems(next);
    setDirty(true);
    setInvalid(-1);
  }
  function submit() {
    const rules = items.map((r) => ({
      ...r,
      values: (r.condition === 'oneOf' ? r.values[0].split(/[,،;؛]/) : r.values).map((value) =>
        normalizeValue(r.field, value),
      ),
    }));
    if (
      rules.length === 1 &&
      rules[0].values.every((v) => !v) &&
      rules[0].condition !== 'between' &&
      rules[0].condition !== 'oneOf'
    ) {
      setInvalid(-1);
      setDirty(false);
      apply({ rules: [], match, page: 1, limit: 12 });
      return;
    }
    const bad = rules.findIndex((r) => !validRule(r));
    setInvalid(bad);
    if (bad >= 0) return;
    setDirty(false);
    apply({ rules, match, page: 1, limit: 12 });
  }
  return (
    <form
      className="box"
      id="filters"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex">
        <div className="cube">
          <SlidersHorizontal />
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
          onChange={(m) => {
            setMatch(m);
            edit(items);
          }}
        />
      </div>
      {items.map((item, i) => (
        <Filter
          key={i}
          item={item}
          update={(r) => edit(items.map((old, j) => (i === j ? r : old)))}
          remove={() => edit(items.filter((_, j) => i !== j))}
        />
      ))}
      <div className="actions flex">
        <button
          type="button"
          className="add"
          disabled={items.length >= maxRules}
          onClick={() => edit([...items, rule('fullName', 'contains')])}
        >
          <Plus />
          {t('Add filter', 'إضافة شرط')}
        </button>
        <div className="grow" />
        <button
          type="button"
          className="muted"
          onClick={() => {
            setMatch('all');
            edit([]);
          }}
        >
          {t('Clear all', 'مسح الكل')}
        </button>
        <button type="submit" className="primary">
          <MagnifyingGlass />
          {t('Search', 'بحث')}
        </button>
      </div>
      <div role="status" id="notice">
        {invalid >= 0
          ? t('Check the values and range in filter ', 'راجع القيم والترتيب في الشرط ') +
            (invalid + 1)
          : dirty
            ? t('Press Search to apply changes', 'اضغط على بحث لتطبيق التغييرات')
            : null}
      </div>
    </form>
  );
}
