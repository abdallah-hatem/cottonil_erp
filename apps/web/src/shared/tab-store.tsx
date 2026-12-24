'use client';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

/*
 * What this browser tab keeps for a page and must never put in its address: a filter on a national
 * ID or a birth date (§1). `sessionStorage`, so a reload and Back find it again. Every value goes
 * when the session ends, in this tab or another. A tab that was closed or elsewhere at that moment
 * hears nothing, and the browser may restore its storage later, so each value also names the
 * operator who stored it: nobody else reads it, and the next one to sign in here erases it.
 */
const PREFIX = 'cottonil-tab:';
/** Stands in for the storage when the browser refuses it: the values then last until a reload. */
const memory = new Map<string, string>();
interface Entry {
  owner: string;
  value: unknown;
}

function parse(text: string | null | undefined): Entry | null {
  try {
    const entry = JSON.parse(text ?? 'null') as Partial<Entry> | null;
    return typeof entry?.owner === 'string' ? { owner: entry.owner, value: entry.value } : null;
  } catch {
    return null;
  }
}

function read(owner: string | null, name: string): unknown {
  let text = memory.get(name);
  try {
    text ??= window.sessionStorage.getItem(PREFIX + name) ?? undefined;
  } catch {
    // Only the memory is left to look in.
  }
  const entry = parse(text);
  return entry && entry.owner === owner ? entry.value : null;
}

function write(owner: string | null, name: string, value: unknown) {
  if (owner === null) return;
  const text = JSON.stringify({ owner, value } satisfies Entry);
  try {
    window.sessionStorage.setItem(PREFIX + name, text);
    memory.delete(name);
  } catch {
    memory.set(name, text);
  }
}

/** Erases every value, or every one that is not `keep`'s (unreadable ones included). */
function erase(keep: string | null = null) {
  const goes = (text: string | null) => keep === null || parse(text)?.owner !== keep;
  for (const [name, text] of memory) if (goes(text)) memory.delete(name);
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(PREFIX) && goes(window.sessionStorage.getItem(key)))
        window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

if (typeof window !== 'undefined') {
  // The workspace announces the end of a session both ways: an expired one, and signing out.
  window.addEventListener('session-expired', () => erase());
  new BroadcastChannel('cottonil-session').onmessage = () => erase();
}

const Owner = createContext<string | null>(null);

/** Whose tab this is: around every signed-in screen, with the operator's id. */
export function TabOwner({ id, children }: { id: string; children: ReactNode }) {
  useEffect(() => erase(id), [id]);
  return <Owner.Provider value={id}>{children}</Owner.Provider>;
}

export interface TabStore {
  read<T>(name: string): T | null;
  write(name: string, value: unknown): void;
}
/** The signed-in operator's values in this tab. */
export function useTab(): TabStore {
  const owner = useContext(Owner);
  return useMemo(
    () => ({
      read: <T,>(name: string) => read(owner, name) as T | null,
      write: (name: string, value: unknown) => write(owner, name, value),
    }),
    [owner],
  );
}

const never = () => () => {};
/**
 * False while the browser takes over the server's markup, then true. What only the tab knows is
 * drawn once it is true; drawn before, the two would differ (React error 418).
 */
export function useHydrated() {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}
