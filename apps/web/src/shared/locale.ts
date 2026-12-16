import { createContext, useContext } from 'react';
export const Arabic = createContext(false);
export function useText() {
  const ar = useContext(Arabic);
  return { ar, t: (en: string, arabic: string) => (ar ? arabic : en) };
}
