'use client';
import { useRef, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { payItemKinds, type PayItemKind, type PayItemType } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { ListManager, type ListForm } from '@/shared/list-manager';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import type { NamesFieldProps } from '@/shared/names-dialog';
import { useKindText } from './labels';

/** The dialog's value: the names, the kind (chosen once, on add) and the optional default. */
interface TypeValue {
  nameEn: string;
  nameAr: string;
  kind: PayItemKind | null;
  defaultAmount: number | null;
}

/**
 * Payroll's pay addition and deduction types (§4): add, rename, hide and show, and set a default
 * amount a one-off payroll line fills when the type is chosen. The kind is chosen once and never changes.
 */
export function PayItemTypes() {
  const { t, ar } = useText();
  const kindText = useKindText();
  const form: ListForm<PayItemType, TypeValue> = {
    blank: { nameEn: '', nameAr: '', kind: null, defaultAmount: null },
    fromItem: (item) => ({
      nameEn: item.nameEn,
      nameAr: item.nameAr,
      kind: item.kind,
      defaultAmount: item.defaultAmount,
    }),
    fields: {
      before: (props) => <KindField {...props} />,
      after: (props) => <DefaultField {...props} />,
      valid: (value) => value.kind !== null,
    },
    // The kind is sent once, on add: a PATCH carrying it is refused.
    body: ({ kind, ...rest }, isNew) => (isNew ? { ...rest, kind } : rest),
  };
  return (
    <ListManager<PayItemType, TypeValue>
      actions={
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/payroll/runs'}>
          <Icon name="calculator" />
          {t('Monthly payroll', 'مسير الرواتب الشهري')}
        </Link>
      }
      path="hr/payroll/item-types"
      code="PAY_ITEM_TYPE"
      columns={{
        leading: [
          {
            key: 'kind',
            header: t('Kind', 'النوع'),
            cell: (item) => (
              <span className="ptKind" data-kind={item.kind}>
                {kindText.name(item.kind)}
              </span>
            ),
          },
        ],
        trailing: [
          {
            key: 'default',
            header: t('Default amount', 'المبلغ الافتراضي'),
            money: true,
            cell: (item) => <Money value={item.defaultAmount} className="ptAmount" />,
          },
        ],
      }}
      form={form}
      copy={{
        title: t('Additions & deductions', 'الإضافات والخصومات'),
        description: t(
          'The types a month’s one-off additions and deductions are chosen from. A default amount fills in when the type is chosen. Hide a type to stop it being chosen.',
          'الأنواع التي تُختار منها الإضافات والخصومات لمرة واحدة في مسير الشهر. يُملأ المبلغ الافتراضي عند اختيار النوع. أخفِ النوع لإيقاف اختياره.',
        ),
        add: t('Add type', 'إضافة نوع'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search additions and deductions', 'البحث في الإضافات والخصومات'),
        searchPlaceholder: t('Name, like Overtime', 'الاسم، مثل عمل إضافي'),
        noMatch: t('No matching types', 'لا توجد أنواع مطابقة'),
        emptyTitle: t('No addition or deduction types yet', 'لا توجد أنواع إضافات أو خصومات بعد'),
        emptyBody: t(
          'Add the first type so Monthly payroll can use it.',
          'أضف أول نوع ليستخدمه مسير الرواتب الشهري.',
        ),
        taken: t(
          'Another type of this kind already has this name.',
          'يوجد نوع آخر من النوع نفسه بهذا الاسم.',
        ),
        placeholders: { en: 'Transport allowance', ar: 'بدل انتقال' },
        failed: t('Could not load the types.', 'تعذر تحميل الأنواع.'),
      }}
    />
  );
}

/** Addition or deduction: two radio buttons on add, the fixed kind on edit. */
function KindField({ value, set, isNew, disabled, id }: NamesFieldProps<TypeValue>) {
  const { t } = useText();
  const kindText = useKindText();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const labelId = `${id}-kind`;
  if (!isNew && value.kind)
    return (
      <div className="nhField">
        <span className="ptLabel" id={labelId}>
          {t('Kind', 'النوع')}
        </span>
        <p className="ptFixed" aria-labelledby={labelId}>
          <span className="ptKind" data-kind={value.kind}>
            {kindText.name(value.kind)}
          </span>
          <span className="ptNote">{t('The kind cannot change.', 'لا يمكن تغيير النوع.')}</span>
        </p>
      </div>
    );
  const choose = (kind: PayItemKind) => set({ kind });
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    // Arrows move in reading order; in Arabic, right goes back.
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const delta = rtl && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') ? -step : step;
    const next = (index + delta + payItemKinds.length) % payItemKinds.length;
    choose(payItemKinds[next]!);
    refs.current[next]?.focus();
  };
  return (
    <div className="nhField">
      <span className="ptLabel" id={labelId}>
        <span>
          {t('Kind', 'النوع')}
          <span aria-hidden="true" className="req">
            *
          </span>
        </span>
      </span>
      <div className="ptSeg" role="radiogroup" aria-labelledby={labelId} aria-required="true">
        {payItemKinds.map((kind, index) => {
          const checked = value.kind === kind;
          return (
            <button
              key={kind}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              // One stop in the tab order: the chosen kind, or the first when none is.
              tabIndex={checked || (value.kind === null && index === 0) ? 0 : -1}
              data-kind={kind}
              disabled={disabled}
              onClick={() => choose(kind)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              <span className="ptSegName">{kindText.name(kind)}</span>
              <span className="ptSegHint">{kindText.hint(kind)}</span>
            </button>
          );
        })}
      </div>
      <p className="ptNote">
        {t(
          'Choose carefully: the kind cannot change later.',
          'اختر بعناية: لا يمكن تغيير النوع لاحقًا.',
        )}
      </p>
    </div>
  );
}

/** The optional default amount, through the app's only money field. */
function DefaultField({ value, set, disabled, id }: NamesFieldProps<TypeValue>) {
  const { t } = useText();
  return (
    <div className="nhField">
      <label htmlFor={`${id}-default`}>
        {t('Default amount (optional)', 'المبلغ الافتراضي (اختياري)')}
      </label>
      <MoneyInput
        id={`${id}-default`}
        value={value.defaultAmount}
        disabled={disabled}
        placeholder="300.00"
        ariaDescribedBy={`${id}-default-hint`}
        onChange={(next) => set({ defaultAmount: next })}
      />
      <p id={`${id}-default-hint`} className="ptNote">
        {t(
          'Fills the amount when this type is chosen for a one-off line in Monthly payroll. Leave empty for no default.',
          'يُملأ به المبلغ عند اختيار هذا النوع لسطر لمرة واحدة في مسير الرواتب الشهري. اتركه فارغًا لعدم وجود مبلغ افتراضي.',
        )}
      </p>
    </div>
  );
}
