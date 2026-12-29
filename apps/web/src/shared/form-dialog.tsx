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
          className="profile box ndDialog"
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
