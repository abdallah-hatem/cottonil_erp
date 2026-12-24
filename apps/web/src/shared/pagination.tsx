'use client';
import { useRef } from 'react';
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
 * A list's page bar, shown even when everything fits on one page: "Showing 1–10 of 14", first /
 * previous / page numbers / next / last (phones: "Page 1 of 2" between the steps), and the page
 * size where the list lets one be chosen. `total` is `null` until the list has loaded once; `busy`
 * locks the bar while a page loads.
 */
export function Pagination({
  page: asked,
  size,
  total,
  busy = false,
  onPage,
  onSize,
}: {
  page: number;
  size: number;
  total: number | null;
  busy?: boolean;
  onPage: (page: number) => void;
  onSize?: (size: PageSize) => void;
}) {
  const { t } = useText();
  const bar = useRef<HTMLElement>(null);
  const pages = Math.max(1, Math.ceil((total ?? 0) / size));
  const page = Math.min(asked, pages);
  const from = (page - 1) * size + 1;
  const to = Math.min(total ?? 0, page * size);
  const locked = busy || total === null;
  function go(target: number) {
    onPage(target);
    // The next page is read from its top: only when that is scrolled off does the view move to it.
    const list = bar.current?.closest('section');
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' });
  }
  const step = (
    target: number,
    icon: 'first' | 'last' | 'caretLeft' | 'caretRight',
    label: string,
  ) => (
    <button
      type="button"
      className="pgBtn"
      aria-label={label}
      disabled={locked || target === page || target < 1 || target > pages}
      onClick={() => go(target)}
    >
      <Icon name={icon} className="arrow" />
    </button>
  );
  return (
    <nav ref={bar} className="flex pgBar" aria-label={t('Pages', 'الصفحات')}>
      <span className="pgSummary" role="status">
        {total === null ? (
          <span className="lmSkeleton pgSummarySkeleton" aria-hidden="true" />
        ) : total === 0 ? (
          t('No results', 'لا توجد نتائج')
        ) : (
          t(`Showing ${from}–${to} of ${total}`, `عرض ${from}–${to} من ${total}`)
        )}
      </span>
      <div className="flex pgPages">
        {step(1, 'first', t('First page', 'الصفحة الأولى'))}
        {step(page - 1, 'caretLeft', t('Previous page', 'الصفحة السابقة'))}
        <span className="pgNow">
          {total === null ? '…' : t(`Page ${page} of ${pages}`, `صفحة ${page} من ${pages}`)}
        </span>
        {window5(page, pages).map((n) => (
          <button
            key={n}
            type="button"
            className={'pgBtn pgNumber' + (n === page ? ' on' : '')}
            aria-current={n === page ? 'page' : undefined}
            aria-label={t(`Page ${n}`, `صفحة ${n}`)}
            disabled={locked && n !== page}
            onClick={() => n !== page && go(n)}
          >
            <bdi>{n}</bdi>
          </button>
        ))}
        {step(page + 1, 'caretRight', t('Next page', 'الصفحة التالية'))}
        {step(pages, 'last', t('Last page', 'الصفحة الأخيرة'))}
      </div>
      {onSize ? (
        <div className="pgSize">
          <Choice
            compact
            label={t('Rows per page', 'عدد الصفوف في الصفحة')}
            value={String(size)}
            options={pageSizes.map(
              (n) => [String(n), t(`${n} per page`, `${n} في الصفحة`)] as const,
            )}
            onChange={(next) => onSize(Number(next) as PageSize)}
          />
        </div>
      ) : null}
    </nav>
  );
}
