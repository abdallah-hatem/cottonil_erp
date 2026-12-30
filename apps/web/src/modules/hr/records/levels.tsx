'use client';
import { useState } from 'react';
import Link from 'next/link';
import {
  incentiveValueValid,
  violationLevelsProblem,
  type EmployeeLevel,
  type IncentiveBasis,
  type IncentiveType,
  type LevelRules,
  type PayRules,
  type Violation,
  type ViolationLevel,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, FormDialog, NumberInput } from '@/shared/form-dialog';
import { daysText } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { ListManager } from '@/shared/list-manager';
import { LoadFailure } from '@/shared/load-failure';
import { localName, useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { NotFound } from '@/shared/not-found';
import { usePageTitle } from '@/shared/page-title';
import { useData } from '@/shared/use-data';
import { useRecordText } from './labels';
import { PayRulesFields, payRulesReady } from './pay-rules';
import { ScaleEditor } from './penalties';

/** HR → Levels: the employee levels (grades); each may have its own rules. */
export function Levels() {
  const { t, ar } = useText();
  const lang = ar ? '/ar' : '/en';
  return (
    <ListManager<EmployeeLevel>
      path="hr/levels"
      code="LEVEL"
      columns={{
        trailing: [
          {
            key: 'rules',
            header: t('Rules', 'القواعد'),
            cell: (item) => (
              <Link className="prLink" href={`${lang}/hr/levels/${item.id}`}>
                <Icon name="settings" size={14} />
                {item.customRules
                  ? t('Own attendance rules', 'قواعد حضور خاصة')
                  : t('Set the rules', 'ضبط القواعد')}
              </Link>
            ),
          },
        ],
      }}
      copy={{
        title: t('Employee levels', 'مستويات الموظفين'),
        description: t(
          'Each employee is set to a level, and each level can have its own attendance rules, penalty for each violation and value for each incentive. Anything a level leaves unset follows the company rules.',
          'يُحدد لكل موظف مستوى، ويمكن أن يكون لكل مستوى قواعد حضور خاصة وجزاء خاص لكل مخالفة وقيمة خاصة لكل حافز. ما لا يحدده المستوى يتبع قواعد الشركة.',
        ),
        add: t('Add level', 'إضافة مستوى'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search levels', 'البحث في المستويات'),
        searchPlaceholder: t('Name, like Supervisor', 'الاسم، مثل مشرف'),
        noMatch: t('No matching levels', 'لا توجد مستويات مطابقة'),
        emptyTitle: t('No levels yet', 'لا توجد مستويات بعد'),
        emptyBody: t(
          'Add the first level, then give it its own rules.',
          'أضف أول مستوى ثم حدد قواعده الخاصة.',
        ),
        taken: t('Another level already has this name.', 'يوجد مستوى آخر بهذا الاسم.'),
        placeholders: { en: 'Skilled worker', ar: 'عامل ماهر' },
        failed: t('Could not load the levels.', 'تعذر تحميل المستويات.'),
      }}
    />
  );
}

function ScaleSummary({ levels }: { levels: ViolationLevel[] }) {
  const { ar } = useText();
  const words = useRecordText();
  return (
    <ol className="prLevels">
      {levels.map((l) => (
        <li key={l.level}>
          {words.actions[l.action]}
          {l.days ? ` (${daysText(l.days, ar)})` : ''}
        </li>
      ))}
    </ol>
  );
}

/** What an incentive is worth, in words. */
function Worth({ basis, value }: { basis: IncentiveBasis; value: number }) {
  const { t, ar } = useText();
  if (basis === 'FIXED') return <Money value={value} />;
  if (basis === 'DAYS') return <span>{daysText(value, ar)}</span>;
  return <span dir="ltr">{t(`${value}% of basic`, `${value}% من الأساسي`)}</span>;
}

/** HR → Levels → one level: its own attendance rules, penalty scales and incentive values. */
export function LevelRulesScreen({ id }: { id: string }) {
  const { t, ar } = useText();
  const lang = ar ? '/ar' : '/en';
  const data = useData<LevelRules>(`hr/levels/${id}/rules`);
  const defaults = useData<PayRules & { updatedAt: string | null }>('hr/pay-rules');
  const violations = useData<Violation[]>('hr/violations');
  const types = useData<IncentiveType[]>('hr/incentive-types');
  const [edits, setEdits] = useState<PayRules | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [scaleFor, setScaleFor] = useState<Violation | null>(null);
  const [valueFor, setValueFor] = useState<IncentiveType | null>(null);
  const rules = data.data;
  usePageTitle(rules ? localName(rules.level, ar) : undefined);

  if (data.status === 404) return <NotFound />;
  if (data.failed)
    return (
      <LoadFailure
        text={t('Could not load the level.', 'تعذر تحميل المستوى.')}
        again={data.reload}
      />
    );
  if (!rules) return <div className="skeleton edSkLong" aria-hidden="true" />;

  const failed = () =>
    setMessage({
      ok: false,
      text: t(
        'Could not save. Check the values and retry.',
        'تعذر الحفظ. راجع القيم وحاول مرة أخرى.',
      ),
    });

  async function call(path: string, method: 'PUT' | 'DELETE', body?: object) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<LevelRules>(`hr/levels/${id}/${path}`, body, undefined, { method });
      data.set(res.data);
      setEdits(null);
      setMessage({
        ok: true,
        text: t(
          'Saved. Draft payrolls use it when next calculated.',
          'تم الحفظ. يُطبق على مسيرات الرواتب المسودة عند إعادة حسابها.',
        ),
      });
      return true;
    } catch {
      failed();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const company = defaults.data ? withoutStamp(defaults.data) : null;
  const shown = edits ?? rules.payRules;
  const scales = new Map(rules.scales.map((s) => [s.violationId, s.levels]));
  const values = new Map(rules.incentives.map((i) => [i.typeId, i.value]));

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <Link className="prBack" href={`${lang}/hr/levels`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t('Employee levels', 'مستويات الموظفين')}
          </Link>
          <h1>
            <bdi className="words">{localName(rules.level, ar)}</bdi>
          </h1>
          <p>
            {t(
              'This level’s own rules. Anything left on “company rules” follows the company’s Attendance, Penalty and Incentive rules.',
              'القواعد الخاصة بهذا المستوى. ما يُترك على "قواعد الشركة" يتبع قواعد الحضور والجزاءات والحوافز العامة.',
            )}
          </p>
        </div>
      </div>
      {message ? (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'prNotice' : 'nhAlert lmAlert'}
        >
          {message.text}
        </p>
      ) : null}

      <section className="box prCard prLevelPart">
        <div className="flex">
          <h2 className="grow">{t('Attendance rules', 'قواعد الحضور والخصم')}</h2>
          {shown ? (
            <>
              {rules.payRules ? (
                <button
                  type="button"
                  className="prDanger"
                  disabled={busy}
                  onClick={() => call('pay-rules', 'DELETE')}
                >
                  {t('Use company rules', 'استخدام قواعد الشركة')}
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => setEdits(null)}>
                  {t('Cancel', 'إلغاء')}
                </button>
              )}
              <button
                type="button"
                className="primary actionLink"
                disabled={busy || !edits || !payRulesReady(edits)}
                onClick={() => call('pay-rules', 'PUT', edits!)}
              >
                <Icon name="check" />
                {t('Save attendance rules', 'حفظ قواعد الحضور')}
              </button>
            </>
          ) : (
            <button type="button" disabled={!company} onClick={() => company && setEdits(company)}>
              <Icon name="edit" />
              {t('Give this level its own rules', 'تحديد قواعد خاصة لهذا المستوى')}
            </button>
          )}
        </div>
        {shown ? (
          <PayRulesFields rules={shown} set={(patch) => setEdits({ ...shown, ...patch })} />
        ) : (
          <p className="muted">
            {t(
              'Follows the company’s attendance rules (day divisor, absence, lateness, overtime and the penalty repetition window).',
              'يتبع قواعد الحضور العامة للشركة (قاسم اليوم والغياب والتأخير والعمل الإضافي وفترة تكرار الجزاءات).',
            )}
          </p>
        )}
      </section>

      <section className="box lmPanel prLevelPart">
        <div className="lmTools">
          <h2>{t('Penalty for each violation', 'الجزاء لكل مخالفة')}</h2>
        </div>
        {violations.failed ? (
          <LoadFailure
            text={t('Could not load the violations.', 'تعذر تحميل المخالفات.')}
            again={violations.reload}
          />
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className="lmTable prTable">
              <caption className="srOnly">
                {t('Penalty for each violation', 'الجزاء لكل مخالفة')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('Violation', 'المخالفة')}</th>
                  <th scope="col">{t('Company rules', 'قواعد الشركة')}</th>
                  <th scope="col">{t('This level', 'هذا المستوى')}</th>
                  <th scope="col">
                    <span className="srOnly">{t('Actions', 'إجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(violations.data ?? []).map((v) => {
                  const own = scales.get(v.id);
                  return (
                    <tr key={v.id}>
                      <td>
                        <bdi className="words prName">{localName(v, ar)}</bdi>
                      </td>
                      <td>
                        <ScaleSummary levels={v.levels} />
                      </td>
                      <td>
                        {own ? (
                          <ScaleSummary levels={own} />
                        ) : (
                          <span className="muted">{t('Company rules', 'قواعد الشركة')}</span>
                        )}
                      </td>
                      <td className="prActions">
                        <button type="button" disabled={busy} onClick={() => setScaleFor(v)}>
                          <Icon name="edit" />
                          {own ? t('Edit', 'تعديل') : t('Customize', 'تخصيص')}
                        </button>
                        {own ? (
                          <button
                            type="button"
                            className="prDanger"
                            disabled={busy}
                            onClick={() => call(`penalties/${v.id}`, 'DELETE')}
                          >
                            {t('Use company rules', 'قواعد الشركة')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="box lmPanel prLevelPart">
        <div className="lmTools">
          <h2>{t('Value of each incentive', 'قيمة كل حافز')}</h2>
        </div>
        {types.failed ? (
          <LoadFailure
            text={t('Could not load the incentive rules.', 'تعذر تحميل لائحة الحوافز.')}
            again={types.reload}
          />
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className="lmTable prTable">
              <caption className="srOnly">{t('Value of each incentive', 'قيمة كل حافز')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Incentive', 'الحافز')}</th>
                  <th scope="col">{t('Company rules', 'قواعد الشركة')}</th>
                  <th scope="col">{t('This level', 'هذا المستوى')}</th>
                  <th scope="col">
                    <span className="srOnly">{t('Actions', 'إجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(types.data ?? []).map((type) => {
                  const own = values.get(type.id);
                  return (
                    <tr key={type.id}>
                      <td>
                        <bdi className="words prName">{localName(type, ar)}</bdi>
                      </td>
                      <td>
                        <Worth basis={type.basis} value={type.value} />
                      </td>
                      <td>
                        {own !== undefined ? (
                          <Worth basis={type.basis} value={own} />
                        ) : (
                          <span className="muted">{t('Company rules', 'قواعد الشركة')}</span>
                        )}
                      </td>
                      <td className="prActions">
                        <button type="button" disabled={busy} onClick={() => setValueFor(type)}>
                          <Icon name="edit" />
                          {own !== undefined ? t('Edit', 'تعديل') : t('Customize', 'تخصيص')}
                        </button>
                        {own !== undefined ? (
                          <button
                            type="button"
                            className="prDanger"
                            disabled={busy}
                            onClick={() => call(`incentives/${type.id}`, 'DELETE')}
                          >
                            {t('Use company rules', 'قواعد الشركة')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {scaleFor ? (
        <ScaleDialog
          title={t(
            `${localName(scaleFor, false)} at ${localName(rules.level, false)}`,
            `${localName(scaleFor, true)} في مستوى ${localName(rules.level, true)}`,
          )}
          initial={scales.get(scaleFor.id) ?? scaleFor.levels}
          onClose={() => setScaleFor(null)}
          onSave={async (levels) => {
            if (await call(`penalties/${scaleFor.id}`, 'PUT', { levels })) setScaleFor(null);
          }}
        />
      ) : null}
      {valueFor ? (
        <ValueDialog
          type={valueFor}
          level={localName(rules.level, ar)}
          initial={values.get(valueFor.id) ?? valueFor.value}
          onClose={() => setValueFor(null)}
          onSave={async (value) => {
            if (await call(`incentives/${valueFor.id}`, 'PUT', { value })) setValueFor(null);
          }}
        />
      ) : null}
    </>
  );
}

function withoutStamp({ updatedAt, ...rules }: PayRules & { updatedAt: string | null }): PayRules {
  void updatedAt;
  return rules;
}

function ScaleDialog({
  title,
  initial,
  onClose,
  onSave,
}: {
  title: string;
  initial: ViolationLevel[];
  onClose: () => void;
  onSave: (levels: ViolationLevel[]) => Promise<void>;
}) {
  const { t } = useText();
  const [levels, setLevels] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog
      title={title}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        await onSave(levels);
        setBusy(false);
      }}
      saving={busy}
      ready={violationLevelsProblem(levels) === null}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <ScaleEditor levels={levels} onChange={setLevels} disabled={busy} />
    </FormDialog>
  );
}

function ValueDialog({
  type,
  level,
  initial,
  onClose,
  onSave,
}: {
  type: IncentiveType;
  level: string;
  initial: number;
  onClose: () => void;
  onSave: (value: number) => Promise<void>;
}) {
  const { t } = useText();
  const words = useRecordText();
  const [value, setValue] = useState<number | null>(initial);
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog
      title={t(
        `${localName(type, false)} at ${level}`,
        `${localName(type, true)} في مستوى ${level}`,
      )}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        await onSave(value!);
        setBusy(false);
      }}
      saving={busy}
      ready={value !== null && incentiveValueValid(type.basis, value)}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <Field label={words.bases[type.basis]} htmlFor="lv-value">
        {type.basis === 'FIXED' ? (
          <MoneyInput
            id="lv-value"
            value={value}
            placeholder="500.00"
            disabled={busy}
            onChange={setValue}
          />
        ) : (
          <NumberInput
            id="lv-value"
            value={value}
            step={type.basis === 'DAYS' ? 0.25 : 0.01}
            max={type.basis === 'DAYS' ? 30 : 100}
            disabled={busy}
            onChange={setValue}
          />
        )}
      </Field>
      <p className="ptNote">
        {t('Company rule', 'قاعدة الشركة')}: <Worth basis={type.basis} value={type.value} />
      </p>
    </FormDialog>
  );
}
