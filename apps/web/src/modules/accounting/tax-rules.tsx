'use client';
import { useState } from 'react';
import {
  TAX_BRACKETS_MAX,
  monthlyIncomeTax,
  taxRulesIssues,
  type TaxRules,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, NumberInput } from '@/shared/form-dialog';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { useData } from '@/shared/use-data';

type Loaded = TaxRules & { updatedAt: string | null };

function withoutStamp({ updatedAt, ...rules }: Loaded): TaxRules {
  void updatedAt;
  return rules;
}

/**
 * Accounting → Tax & insurance: the monthly salary-tax scale and exemption, the martyrs'
 * fund and social insurance rates and wage limits. Draft payrolls use them when next calculated;
 * approved months keep the rules they were calculated with.
 */
export function TaxRulesForm() {
  const { t } = useText();
  const loaded = useData<Loaded>('accounting/tax-rules');
  const [edits, setEdits] = useState<TaxRules | null>(null);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState<number | null>(1_000_000);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // What is on screen: the edits, else the saved rules (`updatedAt` is not part of them).
  const rules: TaxRules | null = edits ?? (loaded.data && withoutStamp(loaded.data));

  if (loaded.failed)
    return (
      <LoadFailure
        text={t('Could not load the rules.', 'تعذر تحميل القواعد.')}
        again={loaded.reload}
      />
    );
  if (!rules) return <div className="skeleton edSkLong" aria-hidden="true" />;

  const complete =
    !JSON.stringify(rules).includes('"percent":null') &&
    !JSON.stringify(rules.insurance).includes('null');
  const issues = complete ? taxRulesIssues(rules) : ['incomplete'];
  const set = (patch: Partial<TaxRules>) => {
    setMessage(null);
    setEdits({ ...rules!, ...patch });
  };
  const setIns = (patch: Partial<TaxRules['insurance']>) =>
    set({ insurance: { ...rules.insurance, ...patch } });
  const setBracket = (i: number, patch: Partial<TaxRules['brackets'][number]>) =>
    set({ brackets: rules.brackets.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<Loaded>('accounting/tax-rules', rules!, undefined, { method: 'PUT' });
      loaded.set(res.data);
      setEdits(null);
      setMessage({
        ok: true,
        text: t(
          'Saved. Draft payrolls use them when next calculated.',
          'تم الحفظ. تُطبق على مسيرات الرواتب المسودة عند إعادة حسابها.',
        ),
      });
    } catch {
      setMessage({
        ok: false,
        text: t(
          'Could not save. Check the values and retry.',
          'تعذر الحفظ. راجع القيم وحاول مرة أخرى.',
        ),
      });
    } finally {
      setBusy(false);
    }
  }

  // Where each slice starts: the widths before it, added up.
  const starts = rules.brackets.map((_, i) =>
    rules.brackets.slice(0, i).reduce((sum, b) => sum + (b.width ?? 0), 0),
  );
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Tax & insurance', 'الضرائب والتأمينات')}</h1>
          <p>
            {t(
              'The monthly salary-tax scale, the martyrs’ fund and social insurance. Tax is worked out last, on the gross less the employee’s insurance, one-off deductions and the fund. No scale: no tax is taken.',
              'شرائح ضريبة كسب العمل الشهرية وصندوق الشهداء والتأمينات الاجتماعية. تُحسب الضريبة في النهاية على الإجمالي بعد خصم حصة العامل في التأمينات والاستقطاعات لمرة واحدة والصندوق. بلا شرائح: لا تُخصم ضريبة.',
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary actionLink"
          disabled={busy || issues.length > 0}
          onClick={save}
        >
          <Icon name="check" />
          {busy ? t('Saving…', 'جار الحفظ…') : t('Save rules', 'حفظ القواعد')}
        </button>
      </div>
      {message ? (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'prNotice' : 'nhAlert lmAlert'}
        >
          {message.text}
        </p>
      ) : null}
      <div className="prCards">
        <section className="box prCard prWide">
          <h2>{t('Monthly salary-tax scale', 'شرائح ضريبة كسب العمل الشهرية')}</h2>
          <Field
            label={t('Exemption (a month)', 'الإعفاء (شهريًا)')}
            htmlFor="tx-exempt"
            hint={t(
              'Taken off the month’s taxable pay before the scale.',
              'يُطرح من الوعاء الشهري قبل الشرائح.',
            )}
          >
            <MoneyInput
              id="tx-exempt"
              value={rules.personalExemption}
              placeholder="1,000.00"
              onChange={(n) => set({ personalExemption: n ?? 0 })}
            />
          </Field>
          <table className="lmTable prTable">
            <caption className="srOnly">{t('Tax slices', 'الشرائح')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('From', 'من')}</th>
                <th scope="col">{t('Slice width', 'عرض الشريحة')}</th>
                <th scope="col">{t('Rate %', 'السعر %')}</th>
              </tr>
            </thead>
            <tbody>
              {rules.brackets.map((b, i) => {
                const start = starts[i]!;
                const last = i === rules.brackets.length - 1;
                return (
                  <tr key={i}>
                    <td className="num">
                      <Money value={start} />
                    </td>
                    <td>
                      {last ? (
                        <span className="muted">{t('and above', 'فأكثر')}</span>
                      ) : (
                        <MoneyInput
                          ariaLabel={t(`Slice ${i + 1} width`, `عرض الشريحة ${i + 1}`)}
                          value={b.width}
                          placeholder="15,000.00"
                          onChange={(n) => setBracket(i, { width: n })}
                        />
                      )}
                    </td>
                    <td>
                      <NumberInput
                        ariaLabel={t(`Slice ${i + 1} rate`, `سعر الشريحة ${i + 1}`)}
                        value={b.percent}
                        step={0.01}
                        max={99.99}
                        onChange={(n) => setBracket(i, { percent: n as number })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex">
            <button
              type="button"
              disabled={rules.brackets.length >= TAX_BRACKETS_MAX}
              onClick={() => {
                // A new slice goes before the open-ended last one; its width and rate are entered.
                const brackets = [...rules.brackets];
                const last = brackets.pop();
                set({
                  brackets: last
                    ? [...brackets, { width: null, percent: last.percent }, last]
                    : [{ width: null, percent: 0 }],
                });
              }}
            >
              <Icon name="plus" />
              {t('Add a slice', 'إضافة شريحة')}
            </button>
            <button
              type="button"
              className="prDanger"
              disabled={rules.brackets.length === 0}
              onClick={() => {
                // The one before the last becomes open-ended.
                const brackets = rules.brackets.slice(0, -1);
                const last = brackets[brackets.length - 1];
                set({ brackets: last ? [...brackets.slice(0, -1), { ...last, width: null }] : [] });
              }}
            >
              <Icon name="trash" />
              {t('Remove a slice', 'حذف شريحة')}
            </button>
          </div>
          <div className="prTry">
            <Field label={t('Try: monthly taxable pay', 'تجربة: الوعاء الشهري')} htmlFor="tx-try">
              <MoneyInput id="tx-try" value={sample} placeholder="10,000.00" onChange={setSample} />
            </Field>
            <p>
              {t('Monthly salary tax', 'ضريبة الشهر')}:{' '}
              <strong>
                <Money
                  value={
                    sample !== null && issues.length === 0 ? monthlyIncomeTax(sample, rules) : null
                  }
                />
              </strong>
            </p>
          </div>
        </section>
        <section className="box prCard">
          <h2>{t('Social insurance', 'التأمينات الاجتماعية')}</h2>
          <Field label={t('Employee share %', 'حصة العامل %')} htmlFor="tx-emp">
            <NumberInput
              id="tx-emp"
              step={0.01}
              max={50}
              value={rules.insurance.employeePercent}
              onChange={(n) => setIns({ employeePercent: n as number })}
            />
          </Field>
          <Field label={t('Company share %', 'حصة الشركة %')} htmlFor="tx-co">
            <NumberInput
              id="tx-co"
              step={0.01}
              max={50}
              value={rules.insurance.employerPercent}
              onChange={(n) => setIns({ employerPercent: n as number })}
            />
          </Field>
          <Field
            label={t('Minimum insured wage (monthly)', 'الحد الأدنى للأجر التأميني (شهريًا)')}
            htmlFor="tx-min"
          >
            <MoneyInput
              id="tx-min"
              value={rules.insurance.minWage}
              placeholder="2,700.00"
              onChange={(n) => setIns({ minWage: n ?? 0 })}
            />
          </Field>
          <Field
            label={t('Maximum insured wage (monthly)', 'الحد الأقصى للأجر التأميني (شهريًا)')}
            htmlFor="tx-max"
          >
            <MoneyInput
              id="tx-max"
              value={rules.insurance.maxWage}
              placeholder="16,700.00"
              onChange={(n) => setIns({ maxWage: n ?? 0 })}
            />
          </Field>
        </section>
        <section className="box prCard">
          <h2>{t('Martyrs’ fund', 'صندوق الشهداء')}</h2>
          <Field
            label={t('Percent of gross pay', 'نسبة من إجمالي الأجر')}
            htmlFor="tx-fund"
            hint={t('Law 4/2021: 0.05%.', 'القانون 4 لسنة 2021: 0.05%.')}
          >
            <NumberInput
              id="tx-fund"
              step={0.01}
              max={10}
              value={rules.martyrPercent}
              onChange={(n) => set({ martyrPercent: n as number })}
            />
          </Field>
        </section>
      </div>
    </>
  );
}
