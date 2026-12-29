'use client';
import { DropdownMenu } from 'radix-ui';
import { Icon, type IconName } from './icon';
import { useText } from './locale';

export interface RowMenuItem {
  icon: IconName;
  label: string;
  onSelect: () => void;
}

/** One ⋯ menu per row, never loose buttons. */
export function RowMenu({
  label,
  busy = false,
  disabled = false,
  items,
}: {
  label: string;
  busy?: boolean;
  disabled?: boolean;
  items: RowMenuItem[];
}) {
  const { ar } = useText();
  return (
    <DropdownMenu.Root dir={ar ? 'rtl' : 'ltr'}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="lmMore"
          aria-label={label}
          aria-busy={busy || undefined}
          disabled={disabled || busy}
        >
          <Icon name={busy ? 'retry' : 'more'} className={busy ? 'lmSpin' : undefined} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu box lmMenu" align="end" sideOffset={4}>
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.icon}
              className="option flex lmItem"
              onSelect={item.onSelect}
            >
              <Icon name={item.icon} />
              <span className="grow">{item.label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
