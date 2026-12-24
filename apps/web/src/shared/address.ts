import { looksPersonal, typedQuery } from '@cottonil/shared';

/*
 * A list's state in the page's address (`?q=&page=`): Back, a reload and a copied link restore it.
 * The browser's own history changes it, which Next.js follows (`useSearchParams`) without asking
 * the server for the page again, and which never moves the viewport.
 */
export function setAddress(params: URLSearchParams, how: 'push' | 'replace') {
  const query = params.toString();
  const url = window.location.pathname + (query ? '?' + query : '');
  if (how === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
}

/** Changes some of the address; `null` drops a value. */
export function changeAddress(changes: Record<string, string | null>, how: 'push' | 'replace') {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  setAddress(params, how);
}

/** The first page is the address without one. */
export const pageValue = (page: number) => (page > 1 ? String(page) : null);

type Params = Pick<URLSearchParams, 'get'>;
/** The address's page: a whole number from 1, or 1 for anything else. */
export function pageFrom(params: Params) {
  const text = params.get('page') ?? '';
  return /^\d{1,6}$/.test(text) ? Math.max(1, Number(text)) : 1;
}
/** The address's search text, or none when it is not one the API takes or an address may hold. */
export function queryFrom(params: Params) {
  const q = typedQuery(params.get('q'));
  return looksPersonal(q) ? '' : q;
}
