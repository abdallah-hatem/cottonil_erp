import type { PreviewInput, Preview, Adjustment } from '@cottonil/shared';
export function preview({
  employeeId,
  month,
  base,
  additions,
  deductions,
}: PreviewInput): Preview | null {
  const sum = (items: Adjustment[]) => items.reduce((amount, line) => amount + line.amount, 0);
  const totalAdditions = sum(additions),
    totalDeductions = sum(deductions);
  const gross = base + totalAdditions;
  if (![gross, totalAdditions, totalDeductions].every(Number.isSafeInteger)) return null;
  return {
    employeeId,
    month,
    base,
    currency: 'EGP',
    totalAdditions,
    totalDeductions,
    net: gross - totalDeductions,
  };
}
