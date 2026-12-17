// Lint fixture: every input below must fail `cottonil-forms/money-input` (see check.mjs).
// Kept outside `src`, so `eslint src`, `tsc` and the build never see it.
import type { ComponentProps, ComponentType } from 'react';

export function RawMoneyInputs({
  big,
  kind,
  rest,
  ui,
}: {
  big: boolean;
  kind: string;
  rest: ComponentProps<'input'>;
  ui: { Input: ComponentType<ComponentProps<'input'>> };
}) {
  return (
    <form>
      <input inputMode="decimal" placeholder="1,250.00" />
      <input type="number" placeholder="1250" />
      <input inputMode={big ? 'decimal' : 'text'} placeholder="1,250.00" />
      <input type={`number`} placeholder="1250" />
      <input type={kind} placeholder="1250" />
      {/* Case-insensitive values and attribute names. */}
      <input inputMode={'DECIMAL' as 'decimal'} placeholder="1,250.00" />
      <input type=" number " placeholder="1250" />
      <input type="Number" placeholder="1250" />
      <input inputmode="decimal" placeholder="1,250.00" />
      {/* Spread attributes can carry inputMode/type unseen. */}
      <input {...rest} placeholder="1,250.00" />
      {/* A member-expression tag resolves by its last name. */}
      <ui.Input inputMode="decimal" placeholder="1,250.00" />
    </form>
  );
}
