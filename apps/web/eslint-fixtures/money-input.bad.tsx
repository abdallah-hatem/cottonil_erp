// Lint fixture: every input below must fail `cottonil-forms/money-input` (see check.mjs).
// Kept outside `src`, so `eslint src`, `tsc` and the build never see it.
export function RawMoneyInputs({ big, kind }: { big: boolean; kind: string }) {
  return (
    <form>
      <input inputMode="decimal" placeholder="1,250.00" />
      <input type="number" placeholder="1250" />
      <input inputMode={big ? 'decimal' : 'text'} placeholder="1,250.00" />
      <input type={`number`} placeholder="1250" />
      <input type={kind} placeholder="1250" />
    </form>
  );
}
