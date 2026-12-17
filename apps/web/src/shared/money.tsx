'use client';
import { formatAmount, formatMoney, type MoneyLocale } from '@cottonil/shared';
import { useText } from './locale';

/*
 * Every money figure renders through this: integer piastres in, `EGP 8,374.50` / `8,374.50 ج.م`
 * out, Western tabular digits in both languages, isolated left to right inside Arabic text. The
 * label sits where `formatMoney` puts it, so the text read from the page equals `formatMoney`.
 */
export function Money({
  value,
  locale,
  className,
}: {
  value: number | null | undefined;
  locale?: MoneyLocale;
  className?: string;
}) {
  const { ar, t } = useText();
  const lang: MoneyLocale = locale ?? (ar ? 'ar' : 'en');
  if (value === null || value === undefined || !Number.isFinite(value)) {
    const none = t('No amount', 'لا يوجد مبلغ');
    return (
      <span className={['money', 'moneyNone', className].filter(Boolean).join(' ')} title={none}>
        <span aria-hidden="true">—</span>
        <span className="srOnly">{none}</span>
      </span>
    );
  }
  const amount = formatAmount(value);
  const full = formatMoney(value, lang);
  const labelFirst = !full.startsWith(amount);
  const label = (
    labelFirst ? full.slice(0, full.length - amount.length) : full.slice(amount.length)
  ).trim();
  const negative = Math.round(value) < 0;
  return (
    <span
      dir="ltr"
      data-tone={negative ? 'danger' : undefined}
      className={['money', negative ? 'moneyNeg' : '', className].filter(Boolean).join(' ')}
    >
      {labelFirst ? (
        <>
          <span className="moneyLabel">{label}</span> <span className="moneyFigure">{amount}</span>
        </>
      ) : (
        <>
          <span className="moneyFigure">{amount}</span> <span className="moneyLabel">{label}</span>
        </>
      )}
    </span>
  );
}
