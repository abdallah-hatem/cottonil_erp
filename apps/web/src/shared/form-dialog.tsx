'use client';
import { useId, useState, type ReactNode, type Ref } from 'react';
import { Dialog } from 'radix-ui';
import { Icon } from './icon';
import { useText } from './locale';

/** What opened the dialog: the focused button, or the row's ⋯ button when its menu did. */
function openedFrom(): HTMLElement | null {
  const active = document.activeElement;
  const menuButton = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const from = menuButton ? document.getElementById(menuButton) : active;
  return from instanceof HTMLElement ? from : null;
}

/**
 * A form in a dialog: the title and the buttons stay, the fields scroll. It opens on its first
 * field, cannot be closed while `saving`, and gives the keyboard back to what opened it.
 */
export function FormDialog({
  title,
  submitLabel,
  busyLabel,
  ready = true,
  danger = false,
  wide = false,
  saving,
  failure,
  formRef,
  submitRef,
  onSubmit,
  onClose,
  children,
}: {
  title: ReactNode;
  submitLabel: string;
  /** The button while `saving`: "Saving…". */
  busyLabel: string;
  /** False keeps the button off: nothing changed yet, or something is missing. */
  ready?: boolean;
  /** The button ends something (someone's access). */
  danger?: boolean;
  /** Room for a table of fields (attendance, a penalty scale). */
  wide?: boolean;
  saving: boolean;
  /** What went wrong, above the buttons. */
  failure?: string | null;
  formRef?: Ref<HTMLFormElement>;
  submitRef?: Ref<HTMLButtonElement>;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { ar, t } = useText();
  const id = useId();
  const [opener] = useState(openedFrom);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={'profile box ndDialog' + (wide ? ' fdWide' : '')}
          aria-describedby={undefined}
          dir={ar ? 'rtl' : 'ltr'}
          onOpenAutoFocus={(e) => {
            // Radix would land on the first control, the ✕; the first field is where work starts.
            const first = document
              .getElementById(id)
              ?.querySelector<HTMLElement>('input:not(:disabled), .choice, [tabindex="0"]');
            if (!first) return;
            e.preventDefault();
            first.focus();
            if (first instanceof HTMLInputElement) first.select();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener?.isConnected) opener.focus();
          }}
        >
          <div className="flex">
            <Dialog.Title className="grow">{title}</Dialog.Title>
            <Dialog.Close aria-label={t('Close', 'إغلاق')} disabled={saving}>
              <Icon name="close" />
            </Dialog.Close>
          </div>
          <form
            ref={formRef}
            id={id}
            className="ndBody scrollbar-clean"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            {children}
          </form>
          {/* Outside the scrolling fields, so a short screen always shows it. */}
          {failure ? (
            <div role="alert" className="nhAlert ndFailed">
              {failure}
            </div>
          ) : null}
          <div className="flex ndActions">
            <button type="button" onClick={onClose} disabled={saving}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button
              ref={submitRef}
              type="submit"
              form={id}
              className={danger ? 'primary ndDanger' : 'primary'}
              disabled={!ready || saving}
            >
              {saving ? busyLabel : submitLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A labelled field inside a form dialog or a rules form. */
export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="nhField">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <p className="ptNote">{hint}</p> : null}
    </div>
  );
}

/**
 * A count field (days, minutes, a percent — never money, which is `MoneyInput`): digits in any of
 * the three digit sets read as Western, `٫` as the dot. The parent holds a number or `null` (empty
 * or not a number); the field keeps what is typed, so `1.` can become `1.5`.
 */
export function NumberInput({
  id,
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  disabled,
  ariaLabel,
  placeholder,
}: {
  id?: string;
  value: number | null;
  onChange: (next: number | null) => void;
  /** 0.25 for days, 1 for minutes, 0.01 for a percent: how many decimals are allowed. */
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  ariaLabel?: string;
  /** A valid example; by default the smallest step above the minimum. */
  placeholder?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const [shown, setShown] = useState(value);
  // A value set from outside (a reset, a loaded record) replaces what is typed.
  if (value !== shown) {
    setShown(value);
    if (value !== parse(text)) setText(value === null ? '' : String(value));
  }
  const decimals = step < 1 ? (String(step).split('.')[1]?.length ?? 2) : 0;
  function parse(raw: string): number | null {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return (
    <input
      id={id}
      dir="ltr"
      className="numInput"
      inputMode={decimals ? 'text' : 'numeric'}
      autoComplete="off"
      aria-label={ariaLabel}
      placeholder={placeholder ?? String(decimals ? step : Math.max(min, 1))}
      disabled={disabled}
      value={text}
      onChange={(e) => {
        const raw = e.target.value
          .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
          .replace(/٫/g, '.')
          .replace(/\s/g, '');
        const allowed = decimals ? new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`) : /^\d*$/;
        if (!allowed.test(raw)) return;
        const n = parse(raw);
        if (n !== null && (n < min || (max !== undefined && n > max))) return;
        setText(raw);
        setShown(n);
        onChange(n);
      }}
    />
  );
}
