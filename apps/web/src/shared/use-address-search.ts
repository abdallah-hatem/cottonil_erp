'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { looksPersonal, typedQuery } from '@cottonil/shared';
import { changeAddress, queryFrom } from './address';

const DEBOUNCE_MS = 300;

/**
 * A list's search box, live: what is typed becomes the address's `?q=` after a short pause, from
 * the first page. `text` is what the box shows, `q` what the list is searched by. A national ID
 * pasted here by mistake is searched for without ever reaching the address.
 */
export function useAddressSearch() {
  const address = queryFrom(useSearchParams());
  const [text, setText] = useState(address);
  const [kept, setKept] = useState('');
  const [seen, setSeen] = useState(address);
  const [sent, setSent] = useState(address);
  if (address !== seen) {
    setSeen(address);
    setSent(address);
    // Changed elsewhere (Back): the box follows. Its own change never undoes typing.
    if (address !== sent) {
      setText(address);
      setKept('');
    }
  }
  const q = kept || address;
  function search(next: string, page: string | null = null) {
    const personal = looksPersonal(next);
    setKept(personal ? next : '');
    setSent(personal ? '' : next);
    changeAddress({ q: personal ? null : next || null, page }, 'replace');
  }
  useEffect(() => {
    const next = typedQuery(text);
    if (next === q) return;
    const timer = window.setTimeout(() => search(next), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, q]);
  return {
    q,
    text,
    setText,
    /** Empties the search at once, and goes to `page` of the whole list. */
    clear(page?: string | null) {
      setText('');
      search('', page);
    },
  };
}
