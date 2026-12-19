import { createContext, useContext, useEffect } from 'react';

/** Lets a page name its record in the workspace breadcrumb (`Employees › Mona Adel`). */
export const PageTitle = createContext<(title: string | null) => void>(() => {});

/** Shows `title` as the breadcrumb's last step while the page is mounted. */
export function usePageTitle(title: string | null | undefined) {
  const set = useContext(PageTitle);
  useEffect(() => {
    set(title ?? null);
    return () => set(null);
  }, [set, title]);
}
