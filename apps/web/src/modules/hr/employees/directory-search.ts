'use client';
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  directoryViews,
  readFilters,
  writeFilters,
  type DirectoryFilters,
  type DirectoryView,
  type KeptFilters,
} from '@cottonil/shared';
import { changeAddress, pageFrom, pageValue, setAddress } from '@/shared/address';
import { useHydrated, useTab, type TabStore } from '@/shared/tab-store';

/** The directory's last address, for the record page's way back. */
const LAST = 'employees-address';
/** Kept filters by the key their address carries (`?tab=`): one per search, the latest few. */
const KEPT = 'employees-filters';
const KEPT_MAX = 20;
/** The open tab in the address; the current employees' is without it. */
const VIEW = 'view';
const viewValue = (view: DirectoryView) => (view === 'current' ? null : view);
type Kept = Record<string, KeptFilters>;

/** Stores what may not go in the address; the key says nothing about it. */
function keep(store: TabStore, filters: KeptFilters, current: string | null) {
  const all = store.read<Kept>(KEPT) ?? {};
  if (current && JSON.stringify(all[current]) === JSON.stringify(filters)) return current;
  const key = Date.now().toString(36);
  store.write(KEPT, Object.fromEntries([...Object.entries(all), [key, filters]].slice(-KEPT_MAX)));
  return key;
}

/**
 * The directory's applied search and page (§1). They live in the address, so Back and a reload
 * restore them, except national IDs and birth dates: those stay in this browser tab
 * (`writeFilters`), found again by the key the address carries, and only by who stored them.
 */
export function useDirectorySearch() {
  const params = useSearchParams();
  const hydrated = useHydrated();
  const store = useTab();
  const tab = params.get('tab');
  const address = params.toString();
  // The server cannot see what the tab keeps: until the page can, it searches for nothing.
  const ready = tab === null || hydrated;
  const page = pageFrom(params);
  const view = directoryViews.find((v) => v === params.get(VIEW)) ?? 'current';
  const [filters, clean] = useMemo(() => {
    const kept = tab !== null && ready ? (store.read<Kept>(KEPT)?.[tab] ?? null) : null;
    const read = readFilters(new URLSearchParams(address), kept);
    const written = writeFilters(read);
    if (written.kept && tab !== null) written.params.set('tab', tab);
    if (view !== 'current') written.params.set(VIEW, view);
    const at = pageValue(page);
    if (at) written.params.set('page', at);
    return [read, written.params.toString()];
  }, [address, tab, ready, page, view, store]);

  // A hand-made address loses what it got wrong, and any ID or birth date typed into it.
  useEffect(() => {
    if (!ready) return;
    if (clean !== address) setAddress(new URLSearchParams(clean), 'replace');
    store.write(LAST, clean);
  }, [ready, clean, address, store]);

  return {
    ready,
    filters,
    page,
    view,
    /** Opens another tab on its first page, with the same search. */
    show: (next: DirectoryView) => changeAddress({ [VIEW]: viewValue(next), page: null }, 'push'),
    /** Applies a search from its first page; false when it is the one already on screen. */
    apply(next: DirectoryFilters) {
      const written = writeFilters(next);
      if (written.kept) written.params.set('tab', keep(store, written.kept, tab));
      if (view !== 'current') written.params.set(VIEW, view);
      if (written.params.toString() === clean) return false;
      setAddress(written.params, 'push');
      return true;
    },
    goTo: (next: number) => changeAddress({ page: pageValue(next) }, 'push'),
  };
}

/** Where the directory was left, as `?…`, or nothing. */
export function useDirectoryAddress() {
  const hydrated = useHydrated();
  const store = useTab();
  const last = hydrated ? store.read<string>(LAST) : null;
  return last ? '?' + last : '';
}
