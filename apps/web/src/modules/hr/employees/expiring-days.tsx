'use client';
import { useState } from 'react';
import { expiringDaysMax, type DocumentSettings } from '@cottonil/shared';
import { api } from '@/lib/api';
import { NumberInput } from '@/shared/form-dialog';
import { useLabels } from './labels';
import { useRecord } from './parts';

const path = 'hr/document-settings';

/** How many days ahead "Expiring soon" looks: HR's own number, for the whole company. */
export function ExpiringDays({ onSaved }: { onSaved: () => void }) {
  const { record, error, again } = useRecord<DocumentSettings>(path);
  const { t } = useLabels();
  if (error)
    return (
      <div className="box docDays">
        <p role="alert" className="grow">
          {t('Could not load the setting.', 'تعذر تحميل الإعداد.')}
        </p>
        <button type="button" onClick={again}>
          {t('Retry', 'إعادة المحاولة')}
        </button>
      </div>
    );
  return record ? <Days initial={record.expiringDays} onSaved={onSaved} /> : null;
}

function Days({ initial, onSaved }: { initial: number | null; onSaved: () => void }) {
  const { t } = useLabels();
  const [saved, setSaved] = useState(initial);
  const [days, setDays] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const { data } = await api<DocumentSettings>(path, { expiringDays: days }, undefined, {
        method: 'PUT',
      });
      setSaved(data.expiringDays);
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="box docDays"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor="expiring-days">
        {t('Days before expiry to list a document', 'عدد الأيام قبل الانتهاء لعرض المستند')}
      </label>
      <NumberInput
        id="expiring-days"
        value={days}
        onChange={setDays}
        min={1}
        max={expiringDaysMax}
        placeholder="45"
      />
      <button type="submit" className="primary" disabled={busy || days === saved}>
        {busy ? t('Saving…', 'جار الحفظ…') : t('Save', 'حفظ')}
      </button>
      {failed ? (
        <p role="alert">{t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.')}</p>
      ) : saved === null ? (
        <p>
          {t(
            'Not set yet: only documents that have already expired are listed.',
            'لم يُحدد بعد: تظهر المستندات المنتهية فقط.',
          )}
        </p>
      ) : null}
    </form>
  );
}
