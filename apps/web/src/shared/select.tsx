import { Select } from 'radix-ui';
import { Icon } from './icon';
import { useText } from './locale';
export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
  compact = false,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (key: T) => void;
  label: string;
  compact?: boolean;
}) {
  const { ar } = useText();
  return (
    <Select.Root dir={ar ? 'rtl' : 'ltr'} value={value} onValueChange={(v) => onChange(v as T)}>
      <Select.Trigger
        type="button"
        className={compact ? 'choice match' : 'choice'}
        aria-label={label}
      >
        <Select.Value />
        <Icon name="caretDown" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={5}
          align={compact ? 'end' : 'start'}
          className="menu selMenu box"
          dir={ar ? 'rtl' : 'ltr'}
        >
          <Select.ScrollUpButton className="selMore">
            <Icon name="caretUp" />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(([id, name]) => (
              <Select.Item className="option flex" key={id} value={id}>
                <Select.ItemText>{name}</Select.ItemText>
                <Select.ItemIndicator>
                  <Icon name="check" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="selMore">
            <Icon name="caretDown" />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
