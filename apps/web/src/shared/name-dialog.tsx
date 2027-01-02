'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { listNameMax } from '@cottonil/shared';
import { FormDialog } from './form-dialog';
import { useText } from './locale';

export interface Named {
  name: string;
}
/** What saving reports back: closed, the name taken, or a failure to show. */
export type NameResult = 'saved' | 'taken' | 'failed';

/**
 * A list's own fields around the name (a pay item type's kind before them, its default amount
 * after). `isNew` is false when editing; `disabled` while saving; `valid` gates Save.
 */
export interface NameDialogFields<V extends Named> {
  before?: (props: NameFieldProps<V>) => ReactNode;
  after?: (props: NameFieldProps<V>) => ReactNode;
  valid?: (value: V) => boolean;
}
export interface NameFieldProps<V extends Named> {
  value: V;
  set: (patch: Partial<V>) => void;
  isNew: boolean;
  disabled: boolean;
  /** A prefix for field ids, unique per dialog. */
  id: string;
}

/** The value as it would be saved: the name trimmed, the list's own fields as they are. */
function cleaned<V extends Named>(value: V): V {
  return { ...value, name: value.name.trim() };
}

/**
 * Add or rename an item of a managed list (§4): one name for both interface languages, required, up
 * to 100 characters after trimming, with a counter, plus the list's own `fields`. Save stays off
 * until something changed and the name is filled; it shows busy and cannot fire twice. A name another item already has is shown
 * under its field. It opens on its first field and closes back to the button that opened it.
 * Mount with a `key` per item so the fields start from that item.
 */
export function NameDialog<V extends Named = Named>({
  title,
  initial,
  blank,
  fields,
  placeholder,
  submitLabel,
  takenText,
  onSubmit,
  onClose,
}: {
  title: ReactNode;
  /** The item being edited; without it the dialog adds a new one starting from `blank`. */
  initial?: V;
  blank?: V;
  fields?: NameDialogFields<V>;
  placeholder: string;
  submitLabel: string;
  /** "Another department already has this name." */
  takenText: string;
  onSubmit: (value: V) => Promise<NameResult>;
  onClose: () => void;
}) {
  const { t } = useText();
  const id = useId();
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState<V>(initial ?? blank ?? ({ name: '' } as V));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Exclude<NameResult, 'saved'> | null>(null);
  // Saving disabled the button that held the keyboard: a refusal hands it to the name to change, a
  // failure back to Save.
  useEffect(() => {
    if (!error) return;
    const taken = form.current?.elements.namedItem('name');
    if (error === 'failed') saveButton.current?.focus();
    else if (taken instanceof HTMLElement) taken.focus();
  }, [error]);
  const clean = cleaned(value);
  const start = initial ? cleaned(initial) : null;
  const changed =
    !start || (Object.keys(clean) as (keyof V)[]).some((key) => clean[key] !== start[key]);
  const valid =
    Boolean(clean.name) && clean.name.length <= listNameMax && (fields?.valid?.(clean) ?? true);
  const set = (patch: Partial<V>) => {
    setValue((current) => ({ ...current, ...patch }));
    if (error) setError(null);
  };
  const fieldProps: NameFieldProps<V> = {
    value,
    set,
    isNew: !initial,
    disabled: saving,
    id,
  };

  async function submit() {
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

  const taken = error === 'taken';
  const length = value.name.trim().length;
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      ready={valid && changed}
      saving={saving}
      failure={
        error === 'failed' ? t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.') : null
      }
      formRef={form}
      submitRef={saveButton}
      onSubmit={submit}
      onClose={onClose}
    >
      {fields?.before?.(fieldProps)}
      <div className="nhField">
        <label htmlFor={`${id}-name`}>
          <span>
            {t('Name', 'الاسم')}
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
          id={`${id}-name`}
          name="name"
          dir="auto"
          required
          autoComplete="off"
          maxLength={listNameMax}
          placeholder={placeholder}
          aria-invalid={taken || length > listNameMax || undefined}
          aria-describedby={taken ? `${id}-name-error` : undefined}
          value={value.name}
          onChange={(e) => set({ name: e.target.value } as Partial<V>)}
        />
        {taken ? (
          <p id={`${id}-name-error`} className="ndError" role="alert">
            {takenText}
          </p>
        ) : null}
      </div>
      {fields?.after?.(fieldProps)}
    </FormDialog>
  );
}
