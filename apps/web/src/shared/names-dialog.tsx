'use client';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { listNameMax } from '@cottonil/shared';
import { Icon } from './icon';
import { useText } from './locale';

export interface Names {
  nameEn: string;
  nameAr: string;
}
/** What saving reports back: closed, a name taken in one language, or a failure to show. */
export type NamesResult = 'saved' | 'takenEn' | 'takenAr' | 'failed';

/**
 * A list's own fields around the names (a pay item type's kind before them, its default amount
 * after). `isNew` is false when editing; `disabled` while saving; `valid` gates Save.
 */
export interface NamesDialogFields<V extends Names> {
  before?: (props: NamesFieldProps<V>) => ReactNode;
  after?: (props: NamesFieldProps<V>) => ReactNode;
  valid?: (value: V) => boolean;
}
export interface NamesFieldProps<V extends Names> {
  value: V;
  set: (patch: Partial<V>) => void;
  isNew: boolean;
  disabled: boolean;
  /** A prefix for field ids, unique per dialog. */
  id: string;
}

/** The value as it would be saved: both names trimmed, the list's own fields as they are. */
function cleaned<V extends Names>(value: V): V {
  return { ...value, nameEn: value.nameEn.trim(), nameAr: value.nameAr.trim() };
}

/** What opened the dialog: the focused button, or the row's ⋯ button when its menu did. */
function openedFrom(): HTMLElement | null {
  const active = document.activeElement;
  const menuButton = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const from = menuButton ? document.getElementById(menuButton) : active;
  return from instanceof HTMLElement ? from : null;
}

/**
 * Add or rename an item of a managed list (§4): English and Arabic names, both required, each up to
 * 100 characters after trimming, with a counter, plus the list's own `fields`. Save stays off until something changed and both
 * names are filled; it shows busy and cannot fire twice. A name another item already has is shown
 * under its field. It opens on its first field and closes back to the button that opened it.
 * Mount with a `key` per item so the fields start from that item.
 */
export function NamesDialog<V extends Names = Names>({
  title,
  initial,
  blank,
  fields,
  placeholders,
  submitLabel,
  takenText,
  onSubmit,
  onClose,
}: {
  title: ReactNode;
  /** The item being edited; without it the dialog adds a new one starting from `blank`. */
  initial?: V;
  blank?: V;
  fields?: NamesDialogFields<V>;
  placeholders: { en: string; ar: string };
  submitLabel: string;
  /** "Another department already has this name." */
  takenText: string;
  onSubmit: (value: V) => Promise<NamesResult>;
  onClose: () => void;
}) {
  const { ar, t } = useText();
  const id = useId();
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [opener] = useState(openedFrom);
  const [names, setNames] = useState<V>(initial ?? blank ?? ({ nameEn: '', nameAr: '' } as V));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Exclude<NamesResult, 'saved'> | null>(null);
  // Saving disabled the button that held the keyboard: a refusal hands it to the name to change, a
  // failure back to Save.
  useEffect(() => {
    if (!error) return;
    const taken = form.current?.elements.namedItem(error === 'takenEn' ? 'nameEn' : 'nameAr');
    if (error === 'failed') saveButton.current?.focus();
    else if (taken instanceof HTMLElement) taken.focus();
  }, [error]);
  const clean = cleaned(names);
  const start = initial ? cleaned(initial) : null;
  const changed =
    !start || (Object.keys(clean) as (keyof V)[]).some((key) => clean[key] !== start[key]);
  const valid =
    Boolean(clean.nameEn && clean.nameAr) &&
    clean.nameEn.length <= listNameMax &&
    clean.nameAr.length <= listNameMax &&
    (fields?.valid?.(clean) ?? true);
  const set = (patch: Partial<V>) => {
    setNames((current) => ({ ...current, ...patch }));
    if (error) setError(null);
  };
  const fieldProps: NamesFieldProps<V> = {
    value: names,
    set,
    isNew: !initial,
    disabled: saving,
    id,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy.current || !valid || !changed) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await onSubmit(clean);
      if (result === 'saved') onClose();
      else setError(result);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const field = (key: 'nameEn' | 'nameAr', lang: 'en' | 'ar') => {
    const taken = error === (lang === 'en' ? 'takenEn' : 'takenAr');
    const length = names[key].trim().length;
    return (
      <div className="nhField">
        <label htmlFor={`${id}-${key}`}>
          <span>
            {lang === 'en'
              ? t('English name', 'الاسم بالإنجليزية')
              : t('Arabic name', 'الاسم بالعربية')}
            <span aria-hidden="true" className="req">
              *
            </span>
          </span>
          <span className={'ndCount' + (length > listNameMax ? ' over' : '')} aria-hidden="true">
            <bdi>
              {length}/{listNameMax}
            </bdi>
          </span>
        </label>
        <input
          id={`${id}-${key}`}
          name={key}
          dir={lang === 'en' ? 'ltr' : 'rtl'}
          lang={lang}
          required
          autoComplete="off"
          maxLength={listNameMax}
          placeholder={lang === 'en' ? placeholders.en : placeholders.ar}
          aria-invalid={taken || length > listNameMax || undefined}
          aria-describedby={taken ? `${id}-${key}-error` : undefined}
          value={names[key]}
          onChange={(e) => set({ [key]: e.target.value } as Partial<V>)}
        />
        {taken ? (
          <p id={`${id}-${key}-error`} className="ndError" role="alert">
            {takenText}
          </p>
        ) : null}
      </div>
    );
  };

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
            e.preventDefault();
            const first = form.current?.querySelector<HTMLElement>('input, [tabindex="0"]');
            first?.focus();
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
          <form ref={form} id={id} className="ndBody scrollbar-clean" onSubmit={submit} noValidate>
            {fields?.before?.(fieldProps)}
            {field('nameEn', 'en')}
            {field('nameAr', 'ar')}
            {fields?.after?.(fieldProps)}
          </form>
          {/* Outside the scrolling fields, so a short screen always shows it. */}
          {error === 'failed' ? (
            <div role="alert" className="nhAlert ndFailed">
              {t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.')}
            </div>
          ) : null}
          <div className="flex ndActions">
            <button type="button" onClick={onClose} disabled={saving}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button
              ref={saveButton}
              type="submit"
              form={id}
              className="primary"
              disabled={!valid || !changed || saving}
            >
              {saving ? t('Saving…', 'جار الحفظ…') : submitLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
