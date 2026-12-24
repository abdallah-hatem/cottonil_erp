'use client';
import { Checkbox as RadixCheckbox } from 'radix-ui';
import { Icon } from './icon';

export function Checkbox({
  checked,
  onCheckedChange,
  id,
  disabled = false,
  ariaLabel,
  ariaInvalid,
  ariaDescribedBy,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  disabled?: boolean;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}) {
  return (
    <RadixCheckbox.Root
      id={id}
      className="chkBox"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid || undefined}
      aria-describedby={ariaDescribedBy}
      onCheckedChange={(v) => onCheckedChange(v === true)}
    >
      <RadixCheckbox.Indicator className="chkMark">
        <Icon name="check" size={13} strokeWidth={2.4} />
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
}
