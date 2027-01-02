'use client';
import { useRef, useState } from 'react';
import { maxFileBytes, type FileKind } from '@cottonil/shared';
import { DatePicker } from '@/shared/date-picker';
import { Icon } from '@/shared/icon';
import { useText } from '@/shared/locale';
import { useFileLabels } from '../employees/labels';

/** The papers that are only kept, not scanned. */
export const moreKinds = [
  'militaryCertificate',
  'workPermit',
  'insurancePrint',
  'proofOfResidence',
  'healthCertificate',
] as const satisfies readonly FileKind[];
type MoreKind = (typeof moreKinds)[number];
export type MoreFiles = Partial<Record<MoreKind, File>>;

/** Files to keep with the new record. HR may add any of them later, so none is asked for here. */
export function MoreDocuments({
  files,
  onChange,
  militaryExpiry,
  onMilitaryExpiry,
  disabled,
}: {
  files: MoreFiles;
  onChange: (next: MoreFiles) => void;
  militaryExpiry: string;
  onMilitaryExpiry: (next: string) => void;
  disabled: boolean;
}) {
  const { t } = useText();
  const { kinds } = useFileLabels();
  const input = useRef<HTMLInputElement>(null);
  const wanted = useRef<MoreKind>('militaryCertificate');
  const [refused, setRefused] = useState<MoreKind | null>(null);
  const notes: Partial<Record<MoreKind, string>> = {
    militaryCertificate: t('Men only', 'للذكور فقط'),
    proofOfResidence: t('Optional', 'اختياري'),
    healthCertificate: t('Optional', 'اختياري'),
  };
  return (
    <div className="moreDocs">
      <h3>{t('Other documents', 'مستندات أخرى')}</h3>
      <p>
        {t(
          'Kept with the record. Anything you do not have now can be added later.',
          'تُحفظ مع السجل. يمكن إضافة ما لا يتوفر الآن لاحقًا.',
        )}
      </p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,application/pdf,.pdf"
        className="srOnly"
        // The visible buttons open this input; hide it so it is not one more control.
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          const fits =
            file.size <= maxFileBytes && /^(image\/(jpeg|png)|application\/pdf)$/.test(file.type);
          setRefused(fits ? null : wanted.current);
          if (fits) onChange({ ...files, [wanted.current]: file });
        }}
      />
      <ul className="docList">
        {moreKinds.map((kind) => {
          const file = files[kind];
          return (
            <li key={kind} aria-label={kinds[kind]}>
              <div className="docRow">
                <div className="grow">
                  <strong>{kinds[kind]}</strong>
                  <small>{file ? <bdi className="words">{file.name}</bdi> : notes[kind]}</small>
                </div>
                {file ? (
                  <button
                    type="button"
                    className="nhSmallBtn"
                    disabled={disabled}
                    aria-label={t('Remove', 'إزالة') + ' ' + kinds[kind]}
                    onClick={() => onChange({ ...files, [kind]: undefined })}
                  >
                    <Icon name="trash" />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="nhSmallBtn"
                  disabled={disabled}
                  aria-label={
                    (file ? t('Change', 'تغيير') : t('Choose', 'اختيار')) + ' ' + kinds[kind]
                  }
                  onClick={() => {
                    wanted.current = kind;
                    input.current?.click();
                  }}
                >
                  <Icon name="upload" />
                  {file ? t('Change', 'تغيير') : t('Choose', 'اختيار')}
                </button>
              </div>
              {refused === kind ? (
                <p role="alert">
                  {t(
                    'Use a JPEG, PNG or PDF file up to 8 MiB.',
                    'استخدم ملف JPEG أو PNG أو PDF بحد أقصى 8 ميجابايت.',
                  )}
                </p>
              ) : null}
              {kind === 'militaryCertificate' && file ? (
                <div className="nhField">
                  <label htmlFor="nh-militaryExpiry">
                    {t('Expiry date, if it has one', 'تاريخ الانتهاء إن وجد')}
                  </label>
                  <DatePicker
                    id="nh-militaryExpiry"
                    placeholder="2030-06-14"
                    value={militaryExpiry}
                    onChange={onMilitaryExpiry}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
