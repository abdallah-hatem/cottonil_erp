'use client';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ListItemRef } from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { changeAddress, pageFrom, pageValue } from './address';
import { Icon } from './icon';
import { LoadFailure } from './load-failure';
import { localName, useText } from './locale';
import { NamesDialog, type Names, type NamesDialogFields, type NamesResult } from './names-dialog';
import { Pagination, pageSizes, type PageSize } from './pagination';
import { RowMenu, type RowMenuItem } from './row-menu';
import { SearchBox } from './search-box';
import { useAddressSearch } from './use-address-search';
import { usePagedList } from './use-paged-list';

/** What a managed list's screen says — the rest (columns, actions, paging) is the same for all. */
export interface ListCopy {
  title: string;
  description: string;
  /** "Add department". */
  add: string;
  /** "Edit Sewing". */
  edit: (name: string) => string;
  /** The search box: "Search departments", and a name it would find. */
  search: string;
  searchPlaceholder: string;
  /** "No matching departments". */
  noMatch: string;
  /** Nothing in the list yet. */
  emptyTitle: string;
  emptyBody: string;
  /** "Another department already has this name." */
  taken: string;
  placeholders: { en: string; ar: string };
  /** "Could not load departments." */
  failed: string;
}

/** A column a list adds to the shared ones (a pay item type's kind or default amount). */
export interface ListColumn<T> {
  key: string;
  header: string;
  cell: (item: T) => ReactNode;
  /** An amount: the figures' decimals line up down the column. */
  money?: boolean;
}

/**
 * What a list's add / edit dialog holds beyond the two names (a pay item type's kind and default
 * amount): the blank value, an item's value, the extra fields, and the body each save sends.
 */
export interface ListForm<T, V extends Names> {
  blank: V;
  fromItem: (item: T) => V;
  fields?: NamesDialogFields<V>;
  /** The request body; by default the whole value. `isNew` is false on edit. */
  body?: (value: V, isNew: boolean) => object;
}

/** What every list here has: two names, and whether it is shown when the list can hide items. */
export type ListRow = ListItemRef & { isActive?: boolean };

/**
 * One managed list (§4) — departments, pay addition / deduction types: a page of the list in its
 * order (English name, Arabic name, shown or hidden, plus the list's own columns), Add, and per
 * row Edit and Hide / Show. Nothing is ever deleted. The API searches and pages the list (`?q=`,
 * `page` and `size` in the address); the browser only shows that page. `path` is the list's API route, `code` its error-code
 * prefix (`DEPARTMENT`).
 */
export function ListManager<T extends ListRow = ListRow, V extends Names = Names>({
  path,
  code,
  copy,
  actions,
  columns,
  form,
  hides = true,
  byName = false,
  menu,
  notice,
  onSaved,
}: {
  path: string;
  code: string;
  copy: ListCopy;
  /** Extra header links (e.g. back to Employees). */
  actions?: ReactNode;
  /** Columns before the names and after them (before the status). */
  columns?: { leading?: ListColumn<T>[]; trailing?: ListColumn<T>[] };
  form?: ListForm<T, V>;
  /** False for a list whose items are never hidden (the companies, §5): no status, no Hide. */
  hides?: boolean;
  /** The list is ordered by name (the companies), so a new item can be on any page. */
  byName?: boolean;
  /** The list's own row actions, after Edit. */
  menu?: (item: T) => RowMenuItem[];
  /** What was just done, under the heading. */
  notice?: ReactNode;
  /** After an item was added or changed. */
  onSaved?: (item: T) => void;
}) {
  const { ar, t } = useText();
  const params = useSearchParams();
  const page = pageFrom(params);
  const urlSize = Number(params.get('size'));
  const size = pageSizes.find((n) => n === urlSize) ?? 20;
  const { q, text, setText, clear } = useAddressSearch();
  const list = usePagedList<T>({
    path: `${path}?${new URLSearchParams({
      ...(hides ? { includeHidden: 'true' } : {}),
      page: String(page),
      limit: String(size),
      ...(q ? { q } : {}),
    })}`,
    page,
    size,
  });
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleFailed, setToggleFailed] = useState(false);
  const { rows, total, loading } = list;

  function resize(next: PageSize) {
    changeAddress({ page: null, size: next === 20 ? null : String(next) }, 'replace');
  }

  const leading = columns?.leading ?? [];
  const trailing = columns?.trailing ?? [];
  // The skeleton's cells take the real cells' places (phones lay rows out by these classes).
  const skeletonCells = [
    ...leading.map(() => 'lmExtra'),
    'lmName lmEn',
    'lmName lmAr',
    ...trailing.map((column) => 'lmExtra' + (column.money ? ' lmMoney' : '')),
    ...(hides ? ['lmStatus'] : []),
    'lmActions',
  ];

  async function toggle(item: T) {
    if (toggling) return;
    setToggling(item.id);
    setToggleFailed(false);
    try {
      const res = await api<T>(`${path}/${item.id}`, { isActive: !item.isActive }, undefined, {
        method: 'PATCH',
      });
      list.replace(res.data);
    } catch {
      setToggleFailed(true);
    } finally {
      setToggling(null);
    }
  }

  async function save(value: V): Promise<NamesResult> {
    const isNew = editing === 'new';
    const body = form?.body ? form.body(value, isNew) : value;
    try {
      if (editing === 'new') {
        const { data } = await api<T>(path, body, undefined, { method: 'POST' });
        if (byName) {
          // On one page it is in sight; on more, a search for it shows it.
          if (q || total === null || total >= size) setText(data.nameEn);
          list.reload();
          onSaved?.(data);
          return 'saved';
        }
        // A new item goes last: show the last page of the whole list, where it landed. A search
        // hides how long that list is, so ask for a page past its end (usePagedList goes back).
        const last = q || total === null ? 999_999 : Math.ceil((total + 1) / size);
        if (last !== page) clear(pageValue(last));
        else list.reload();
        onSaved?.(data);
      } else if (editing) {
        const { data } = await api<T>(`${path}/${editing.id}`, body, undefined, {
          method: 'PATCH',
        });
        list.replace(data);
        onSaved?.(data);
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
        <p role="alert" className="nhAlert lmAlert">
          {t('Could not change the item. Please retry.', 'تعذر تعديل العنصر. حاول مرة أخرى.')}
        </p>
      ) : null}
      {notice}
      <section className="box lmPanel" aria-busy={loading}>
        <div className="lmTools">
          <SearchBox
            label={copy.search}
            placeholder={copy.searchPlaceholder}
            value={text}
            onChange={setText}
          />
        </div>
        {list.failed ? (
          <LoadFailure text={copy.failed} again={list.reload} />
        ) : !loading && !rows?.length ? (
          q ? (
            <div className="empty">
              <h3>{copy.noMatch}</h3>
              <p>
                {t(
                  'Try part of the English or the Arabic name.',
                  'جرّب جزءًا من الاسم بالعربية أو بالإنجليزية.',
                )}
              </p>
              <button type="button" onClick={() => clear()}>
                {t('Clear search', 'مسح البحث')}
              </button>
            </div>
          ) : (
            <div className="empty">
              <h3>{copy.emptyTitle}</h3>
              <p>{copy.emptyBody}</p>
              {addButton}
            </div>
          )
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable' + (loading && rows?.length ? ' lmDim' : '')}>
              <caption className="srOnly">{copy.title}</caption>
              <thead>
                <tr>
                  {leading.map((column) => (
                    <th key={column.key} scope="col">
                      {column.header}
                    </th>
                  ))}
                  <th scope="col">{t('English name', 'الاسم بالإنجليزية')}</th>
                  <th scope="col">{t('Arabic name', 'الاسم بالعربية')}</th>
                  {trailing.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className={column.money ? 'lmMoney' : undefined}
                    >
                      {column.header}
                    </th>
                  ))}
                  {hides ? (
                    <th scope="col" className="lmStatusCol">
                      {t('Status', 'الحالة')}
                    </th>
                  ) : null}
                  <th scope="col" className="lmActionsCol">
                    <span className="srOnly">{t('Actions', 'الإجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows?.length
                  ? rows.map((item) => (
                      <tr key={item.id} data-hidden={(hides && !item.isActive) || undefined}>
                        {leading.map((column) => (
                          <td key={column.key} className="lmExtra" data-column={column.key}>
                            {column.cell(item)}
                          </td>
                        ))}
                        <td className="lmName lmEn" dir="ltr" lang="en">
                          <bdi className="words">{item.nameEn}</bdi>
                        </td>
                        <td className="lmName lmAr" dir="rtl" lang="ar">
                          <bdi className="words">{item.nameAr}</bdi>
                        </td>
                        {trailing.map((column) => (
                          <td
                            key={column.key}
                            className={'lmExtra' + (column.money ? ' lmMoney' : '')}
                            data-column={column.key}
                          >
                            {column.cell(item)}
                          </td>
                        ))}
                        {hides ? (
                          <td className="lmStatus">
                            <span className={'status' + (item.isActive ? '' : ' off')}>
                              {item.isActive ? t('Shown', 'ظاهر') : t('Hidden', 'مخفي')}
                            </span>
                          </td>
                        ) : null}
                        <td className="lmActionsCol lmActions">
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
                              ...(menu?.(item) ?? []),
                              ...(hides
                                ? [
                                    {
                                      icon: item.isActive ? 'hide' : 'show',
                                      label: item.isActive
                                        ? t('Hide', 'إخفاء')
                                        : t('Show', 'إظهار'),
                                      onSelect: () => void toggle(item),
                                    } as const,
                                  ]
                                : []),
                            ]}
                          />
                        </td>
                      </tr>
                    ))
                  : Array.from({ length: 5 }, (_, i) => (
                      <tr key={i} aria-hidden="true" className="lmSkeletonRow">
                        {skeletonCells.map((cell, c) => (
                          <td key={c} className={cell}>
                            <span className="lmSkeleton" />
                          </td>
                        ))}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Nothing has loaded, so there is nothing to page through: Retry is the only way on. */}
        {list.failed && total === null ? null : (
          <Pagination
            page={page}
            size={size}
            total={total}
            busy={loading}
            onPage={(next) => changeAddress({ page: pageValue(next) }, 'replace')}
            onSize={resize}
          />
        )}
      </section>
      {editing ? (
        <NamesDialog<V>
          key={editing === 'new' ? 'new' : editing.id}
          title={editing === 'new' ? copy.add : copy.edit(localName(editing, ar))}
          blank={form?.blank}
          initial={
            editing === 'new'
              ? undefined
              : form
                ? form.fromItem(editing)
                : ({ nameEn: editing.nameEn, nameAr: editing.nameAr } as V)
          }
          fields={form?.fields}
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
