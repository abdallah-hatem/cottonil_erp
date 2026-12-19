import type { Preview, PreviewInput, PreviewLine } from '@cottonil/shared';

/**
 * Net pay = base + additions − deductions (§3), in integer piastres. `null` when a sum leaves the
 * safe-integer range. The lines come already checked against their types (§4) and are echoed.
 */
export function preview({
  employeeId,
  month,
  base,
  additions,
  deductions,
}: Omit<PreviewInput, 'additions' | 'deductions'> & {
  additions: PreviewLine[];
  deductions: PreviewLine[];
}): Preview | null {
  const sum = (items: PreviewLine[]) => items.reduce((amount, line) => amount + line.amount, 0);
  const totalAdditions = sum(additions),
    totalDeductions = sum(deductions);
  const gross = base + totalAdditions;
  if (![gross, totalAdditions, totalDeductions].every(Number.isSafeInteger)) return null;
  return {
    employeeId,
    month,
    base,
    currency: 'EGP',
    additions,
    deductions,
    totalAdditions,
    totalDeductions,
    net: gross - totalDeductions,
  };
}
