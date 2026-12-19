'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import type { ListItem, Meta } from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { Icon } from './icon';
import { localName, useText } from './locale';
import { NamesDialog, type Names, type NamesResult } from './names-dialog';
import { Pagination, pageSizes, type PageSize } from './pagination';

/** What a managed list's screen says — the rest (columns, actions, paging) is the same for all. */
export interface ListCopy {
  title: string;
  description: string;
  /** "Add department". */
  add: string;
  /** "Edit Sewing". */
  edit: (name: string) => string;
  emptyTitle: string;
  emptyBody: string;
  /** "Another department already has this name." */
  taken: string;
  placeholders: { en: string; ar: string };
  /** "Could not load departments." */
  failed: string;
}

/**
 * One managed list (§4) — departments now, pay addition / deduction types next: a page of the list
 * in its order (English name, Arabic name, shown or hidden), Add, and per row Edit and Hide / Show.
 * Nothing is ever deleted. The API pages the list (`?page=&size=` in the URL); the browser only
 * shows that page. `path` is the list's API route, `code` its error-code prefix (`DEPARTMENT`).
 */
export function ListManager({
  path,
  code,
  copy,
  actions,
}: {
  path: string;
  code: string;
  copy: ListCopy;
  /** Extra header links (e.g. back to Employees). */
  actions?: ReactNode;
}) {
  const { ar, t } = useText();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const urlPage = Number(params.get('page'));
  const page = Number.isInteger(urlPage) && urlPage >= 1 ? urlPage : 1;
  const urlSize = Number(params.get('size'));
  const size: PageSize = (pageSizes as readonly number[]).includes(urlSize)
    ? (urlSize as PageSize)
    : 20;
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; rows: ListItem[]; meta?: Meta } | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<ListItem | 'new' | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleFailed, setToggleFailed] = useState(false);
  const key = `${page}:${size}:${version}`;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      includeHidden: 'true',
      page: String(page),
      limit: String(size),
    });
    api<ListItem[]>(`${path}?${query}`, undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setFailed(false);
        setResult({ key, rows: res.data, meta: res.meta });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [path, page, size, key]);

  function go(next: { page?: number; size?: PageSize }) {
    const query = new URLSearchParams(params.toString());
    const nextPage = next.page ?? page;
    const nextSize = next.size ?? size;
    if (nextPage > 1) query.set('page', String(nextPage));
    else query.delete('page');
    if (nextSize !== 20) query.set('size', String(nextSize));
    else query.delete('size');
    const s = query.toString();
    // Paging never moves the viewport (building-frontends: tables and pagination).
    router.replace(`${pathname}${s ? `?${s}` : ''}`, { scroll: false });
  }

  const rows = result?.rows;
  const total = result?.meta?.total ?? 0;
  const refreshing = Boolean(result) && result?.key !== key;

  function replace(item: ListItem) {
    setResult((r) => r && { ...r, rows: r.rows.map((i) => (i.id === item.id ? item : i)) });
  }

  async function toggle(item: ListItem) {
    if (toggling) return;
    setToggling(item.id);
    setToggleFailed(false);
    try {
      const res = await api<ListItem>(
        `${path}/${item.id}`,
        { isActive: !item.isActive },
        undefined,
        { method: 'PATCH' },
      );
      replace(res.data);
    } catch {
      setToggleFailed(true);
    } finally {
      setToggling(null);
    }
  }

  async function save(names: Names): Promise<NamesResult> {
    try {
      if (editing === 'new') {
        await api<ListItem>(path, names, undefined, { method: 'POST' });
        // A new item goes last: show the last page, where it landed.
        const last = Math.max(1, Math.ceil((total + 1) / size));
        if (last !== page) go({ page: last });
        else setVersion((v) => v + 1);
      } else if (editing) {
        replace(
          (await api<ListItem>(`${path}/${editing.id}`, names, undefined, { method: 'PATCH' }))
            .data,
        );
      }
      return 'saved';
    } catch (err) {
      if (err instanceof ApiError && err.code === `${code}_NAME_EN_TAKEN`) return 'takenEn';
      if (err instanceof ApiError && err.code === `${code}_NAME_AR_TAKEN`) return 'takenAr';
      return 'failed';
    }
  }

  const addButton = (
    <button type="button" className="primary actionLink" onClick={() => setEditing('new')}>
      <Icon name="plus" />
      {copy.add}
    </button>
  );

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        {actions}
        {addButton}
      </div>
      {toggleFailed ? (
        <p role="alert" className="nhAlert">
          {t('Could not change the item. Please retry.', 'تعذر تعديل العنصر. حاول مرة أخرى.')}
        </p>
      ) : null}
      <section className="box lmPanel" aria-busy={!rows || refreshing}>
        {failed && !rows ? (
          <div role="alert" className="empty">
            <p>{copy.failed}</p>
            <button type="button" onClick={() => setVersion((v) => v + 1)}>
              <Icon name="retry" />
              {t('Retry', 'إعادة المحاولة')}
            </button>
          </div>
        ) : rows && !rows.length && total === 0 ? (
          <div className="empty">
            <h3>{copy.emptyTitle}</h3>
            <p>{copy.emptyBody}</p>
            {addButton}
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable' + (refreshing ? ' lmDim' : '')}>
              <caption className="srOnly">{copy.title}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('English name', 'الاسم بالإنجليزية')}</th>
                  <th scope="col">{t('Arabic name', 'الاسم بالعربية')}</th>
                  <th scope="col" className="lmStatusCol">
                    {t('Status', 'الحالة')}
                  </th>
                  <th scope="col" className="lmActionsCol">
                    <span className="srOnly">{t('Actions', 'الإجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows
                  ? rows.map((item) => (
                      <tr key={item.id} data-hidden={!item.isActive || undefined}>
                        <td className="lmName" dir="ltr" lang="en">
                          <bdi className="words">{item.nameEn}</bdi>
                        </td>
                        <td className="lmName" dir="rtl" lang="ar">
                          <bdi className="words">{item.nameAr}</bdi>
                        </td>
                        <td>
                          <span className={'status' + (item.isActive ? '' : ' off')}>
                            {item.isActive ? t('Shown', 'ظاهر') : t('Hidden', 'مخفي')}
                          </span>
                        </td>
                        <td className="lmActionsCol">
                          <RowMenu
                            label={t(
                              `Actions for ${localName(item, ar)}`,
                              `إجراءات ${localName(item, ar)}`,
                            )}
                            busy={toggling === item.id}
                            disabled={toggling !== null && toggling !== item.id}
                            items={[
                              {
                                icon: 'edit',
                                label: t('Edit', 'تعديل'),
                                onSelect: () => setEditing(item),
                              },
                              item.isActive
                                ? {
                                    icon: 'hide',
                                    label: t('Hide', 'إخفاء'),
                                    onSelect: () => void toggle(item),
                                  }
                                : {
                                    icon: 'show',
                                    label: t('Show', 'إظهار'),
                                    onSelect: () => void toggle(item),
                                  },
                            ]}
                          />
                        </td>
                      </tr>
                    ))
                  : Array.from({ length: 5 }, (_, i) => (
                      <tr key={i} aria-hidden="true" className="lmSkeletonRow">
                        {[0, 1, 2, 3].map((c) => (
                          <td key={c}>
                            <span className="lmSkeleton" />
                          </td>
                        ))}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          size={size}
          total={total}
          busy={!rows || refreshing}
          onPage={(next) => go({ page: next })}
          onSize={(next) => go({ page: 1, size: next })}
        />
      </section>
      {editing ? (
        <NamesDialog
          key={editing === 'new' ? 'new' : editing.id}
          title={editing === 'new' ? copy.add : copy.edit(localName(editing, ar))}
          initial={
            editing === 'new' ? undefined : { nameEn: editing.nameEn, nameAr: editing.nameAr }
          }
          placeholders={copy.placeholders}
          submitLabel={editing === 'new' ? t('Add', 'إضافة') : t('Save', 'حفظ')}
          takenText={copy.taken}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

/** One ⋯ menu per row, never loose buttons. */
function RowMenu({
  label,
  busy,
  disabled,
  items,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  items: { icon: 'edit' | 'hide' | 'show'; label: string; onSelect: () => void }[];
}) {
  const { ar } = useText();
  return (
    <DropdownMenu.Root dir={ar ? 'rtl' : 'ltr'}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="lmMore"
          aria-label={label}
          aria-busy={busy || undefined}
          disabled={disabled || busy}
        >
          <Icon name={busy ? 'retry' : 'more'} className={busy ? 'lmSpin' : undefined} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu box lmMenu" align="end" sideOffset={4}>
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.icon}
              className="option flex lmItem"
              onSelect={item.onSelect}
            >
              <Icon name={item.icon} />
              <span className="grow">{item.label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
