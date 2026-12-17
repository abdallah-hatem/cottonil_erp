// Lint fixture: none of these may trip `cottonil-forms/money-input` (see check.mjs).
export function AllowedInputs({ code }: { code: boolean }) {
  return (
    <form>
      <input inputMode="numeric" placeholder="29001011234567" />
      <input type="text" placeholder="EMP-1001" />
      <input inputMode={code ? 'numeric' : undefined} placeholder="42" />
      <input type="search" placeholder="Name or code" />
      <input inputMode={'NUMERIC' as const} placeholder="1001" />
    </form>
  );
}
