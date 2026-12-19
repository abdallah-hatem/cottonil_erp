'use client';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
 * Add or rename an item of a managed list (§4): English and Arabic names, both required, each up to
 * 100 characters after trimming, with a counter. Save stays off until something changed and both
 * names are filled; it shows busy and cannot fire twice. A name another item already has is shown
 * under its field. Mount with a `key` per item so the fields start from that item.
 */
export function NamesDialog({
  title,
  initial,
  placeholders,
  submitLabel,
  takenText,
  onSubmit,
  onClose,
}: {
  title: ReactNode;
  initial?: Names;
  placeholders: { en: string; ar: string };
  submitLabel: string;
  /** "Another department already has this name." */
  takenText: string;
  onSubmit: (names: Names) => Promise<NamesResult>;
  onClose: () => void;
}) {
  const { ar, t } = useText();
  const id = useId();
  const busy = useRef(false);
  const [names, setNames] = useState<Names>(initial ?? { nameEn: '', nameAr: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Exclude<NamesResult, 'saved'> | null>(null);
  const clean = { nameEn: names.nameEn.trim(), nameAr: names.nameAr.trim() };
  const changed =
    !initial || clean.nameEn !== initial.nameEn.trim() || clean.nameAr !== initial.nameAr.trim();
  const valid =
    Boolean(clean.nameEn && clean.nameAr) &&
    clean.nameEn.length <= listNameMax &&
    clean.nameAr.length <= listNameMax;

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

  const field = (key: keyof Names, lang: 'en' | 'ar') => {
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
          onChange={(e) => {
            setNames({ ...names, [key]: e.target.value });
            if (error) setError(null);
          }}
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
        >
          <div className="flex">
            <Dialog.Title className="grow">{title}</Dialog.Title>
            <Dialog.Close aria-label={t('Close', 'إغلاق')} disabled={saving}>
              <Icon name="close" />
            </Dialog.Close>
          </div>
          <form id={id} className="ndBody scrollbar-clean" onSubmit={submit} noValidate>
            {field('nameEn', 'en')}
            {field('nameAr', 'ar')}
            {error === 'failed' ? (
              <div role="alert" className="nhAlert">
                {t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.')}
              </div>
            ) : null}
          </form>
          <div className="flex ndActions">
            <button type="button" onClick={onClose} disabled={saving}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button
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
