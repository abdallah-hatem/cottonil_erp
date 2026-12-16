'use client';
import { Checkbox as RadixCheckbox } from 'radix-ui';
import { Check } from '@phosphor-icons/react';

export function Checkbox({
  checked,
  onCheckedChange,
  id,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <RadixCheckbox.Root
      id={id}
      className="chkBox"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onCheckedChange={(v) => onCheckedChange(v === true)}
    >
      <RadixCheckbox.Indicator className="chkMark">
        <Check weight="bold" />
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
}
