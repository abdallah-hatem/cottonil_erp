'use client';
import { Icon } from './icon';
import { useText } from './locale';
import { Choice } from './select';

export const pageSizes = [10, 20, 50] as const;
export type PageSize = (typeof pageSizes)[number];

/** Up to five page numbers around the current one. */
function window5(page: number, pages: number) {
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
}

/**
 * A managed list's page bar, always shown — even when everything fits on one page: "Showing 1–10
 * of 14", first / previous / page numbers / next / last, and the page size. `busy` locks it while
 * the next page loads.
 */
export function Pagination({
  page,
  size,
  total,
  busy = false,
  onPage,
  onSize,
}: {
  page: number;
  size: PageSize;
  total: number;
  busy?: boolean;
  onPage: (page: number) => void;
  onSize: (size: PageSize) => void;
}) {
  const { t } = useText();
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  const step = (
    target: number,
    icon: 'first' | 'last' | 'caretLeft' | 'caretRight',
    label: string,
  ) => (
    <button
      type="button"
      className="pgBtn"
      aria-label={label}
      disabled={busy || target === page || target < 1 || target > pages}
      onClick={() => onPage(target)}
    >
      <Icon name={icon} className="arrow" />
    </button>
  );
  return (
    <nav className="flex pgBar" aria-label={t('Pages', 'الصفحات')}>
      <span className="pgSummary" role="status">
        {t(`Showing ${from}–${to} of ${total}`, `عرض ${from}–${to} من ${total}`)}
      </span>
      <div className="flex pgPages">
        {step(1, 'first', t('First page', 'الصفحة الأولى'))}
        {step(page - 1, 'caretLeft', t('Previous page', 'الصفحة السابقة'))}
        {window5(page, pages).map((n) => (
          <button
            key={n}
            type="button"
            className={'pgBtn' + (n === page ? ' on' : '')}
            aria-current={n === page ? 'page' : undefined}
            aria-label={t(`Page ${n}`, `صفحة ${n}`)}
            disabled={busy && n !== page}
            onClick={() => n !== page && onPage(n)}
          >
            <bdi>{n}</bdi>
          </button>
        ))}
        {step(page + 1, 'caretRight', t('Next page', 'الصفحة التالية'))}
        {step(pages, 'last', t('Last page', 'الصفحة الأخيرة'))}
      </div>
      <div className="pgSize">
        <Choice
          compact
          label={t('Rows per page', 'عدد الصفوف في الصفحة')}
          value={String(size)}
          options={pageSizes.map((n) => [String(n), t(`${n} per page`, `${n} في الصفحة`)] as const)}
          onChange={(next) => onSize(Number(next) as PageSize)}
        />
      </div>
    </nav>
  );
}
