'use client';
import { useSyncExternalStore } from 'react';

/*
 * What this browser tab keeps for a page and must never put in its address: a filter on a national
 * ID or a birth date (§1). `sessionStorage`, so a reload and Back find it again; every value goes
 * when the session ends, in this tab or another.
 */
const PREFIX = 'cottonil-tab:';
/** Stands in for the storage when the browser refuses it: the values then last until a reload. */
const memory = new Map<string, string>();

export function readTab<T>(name: string): T | null {
  try {
    const text = memory.get(name) ?? window.sessionStorage.getItem(PREFIX + name);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export function writeTab(name: string, value: unknown) {
  const text = JSON.stringify(value);
  try {
    window.sessionStorage.setItem(PREFIX + name, text);
    memory.delete(name);
  } catch {
    memory.set(name, text);
  }
}

function clearTab() {
  memory.clear();
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

if (typeof window !== 'undefined') {
  // The workspace announces the end of a session both ways: an expired one, and signing out.
  window.addEventListener('session-expired', clearTab);
  new BroadcastChannel('cottonil-session').onmessage = clearTab;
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
