'use client';
import { useRef } from 'react';
import { ArrowClockwise, Trash, UploadSimple } from '@phosphor-icons/react';
import type { DocumentKind, ScanResult } from '@cottonil/shared';
import { useNewHireLabels, type ScanErrorKind } from './labels';

export interface SlotState {
  file: File | null;
  previewUrl: string | null;
  status: 'idle' | 'uploading' | 'ready' | 'error' | 'expired';
  scan: ScanResult | null;
  error: ScanErrorKind | null;
}

export const emptySlot: SlotState = {
  file: null,
  previewUrl: null,
  status: 'idle',
  scan: null,
  error: null,
};

interface DocumentPaneProps {
  activeDoc: DocumentKind;
  onSelectDoc: (kind: DocumentKind) => void;
  slots: Record<DocumentKind, SlotState>;
  hasConflict: boolean;
  onUpload: (kind: DocumentKind, file: File) => void;
  onRetry: (kind: DocumentKind) => void;
  onRemove: (kind: DocumentKind) => void;
  hiddenMobile: boolean;
}

const kinds: readonly DocumentKind[] = ['nationalId', 'birthCertificate'];

export function DocumentPane({
  activeDoc,
  onSelectDoc,
  slots,
  hasConflict,
  onUpload,
  onRetry,
  onRemove,
  hiddenMobile,
}: DocumentPaneProps) {
  const { t, docs, scanError } = useNewHireLabels();
  const inputRef = useRef<HTMLInputElement>(null);
  const current = slots[activeDoc];

  function statusSummary(kind: DocumentKind): string {
    const slot = slots[kind];
    if (slot.status === 'uploading') return t('Scanning locally…', 'جار المسح محلياً…');
    if (slot.status === 'expired') return t('Expired', 'منتهي الصلاحية');
    if (slot.status === 'error') return t('Scan failed', 'فشل المسح');
    if (slot.status === 'ready' && slot.scan) {
      const readCount = slot.scan.fields.filter((f) => f.value !== null).length;
      if (kind === 'birthCertificate' && hasConflict) {
        return t('Scanned · conflict', 'تم المسح · تعارض');
      }
      return t(`Scanned · ${readCount}/3 fields`, `تم المسح · ${readCount}/3 حقول`);
    }
    return t('Optional · JPEG/PNG', 'اختياري · JPEG/PNG');
  }

  return (
    <section
      className={'box nhPane' + (hiddenMobile ? ' hideMobile' : '')}
      aria-label={t('Source documents', 'مستندات الهوية')}
    >
      <div className="flex nhHead">
        <h2 className="grow">{t('Source documents', 'مستندات الهوية')}</h2>
        <span className="nhBadge soft">{t('Local OCR', 'قراءة محلية')}</span>
      </div>

      <div className="nhDocTabs" role="tablist">
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={activeDoc === kind}
            className={'nhDocTab' + (activeDoc === kind ? ' active' : '')}
            onClick={() => onSelectDoc(kind)}
          >
            <strong>{docs[kind]}</strong>
            <span>{statusSummary(kind)}</span>
          </button>
        ))}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png"
        className="srOnly"
        aria-label={t(`Upload ${docs[activeDoc]}`, `رفع ${docs[activeDoc]}`)}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) onUpload(activeDoc, file);
        }}
      />

      {current.previewUrl ? (
        <div className="nhPreview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={current.previewUrl}
            alt={t(`${docs[activeDoc]} preview`, `معاينة ${docs[activeDoc]}`)}
          />
          {current.status === 'uploading' && (
            <div className="nhProgress" role="status">
              {t('Reading document locally…', 'جار قراءة المستند محلياً…')}
            </div>
          )}
        </div>
      ) : (
        <div className="nhDrop">
          <p>
            {t(
              `Upload a synthetic ${docs[activeDoc].toLowerCase()} (JPEG or PNG, up to 8 MiB).`,
              `ارفع صورة تجريبية لـ ${docs[activeDoc]} (JPEG أو PNG بحد أقصى 8 ميجابايت).`,
            )}
          </p>
          <button
            type="button"
            className="primary"
            disabled={current.status === 'uploading'}
            onClick={() => inputRef.current?.click()}
          >
            <UploadSimple />
            {current.status === 'uploading'
              ? t('Scanning…', 'جار المسح…')
              : t(`Upload ${docs[activeDoc]}`, `رفع ${docs[activeDoc]}`)}
          </button>
        </div>
      )}

      {current.error && (
        <div role="alert" className="nhAlert">
          <span>{scanError(current.error)}</span>
          {current.file && current.status === 'error' && (
            <button type="button" className="nhSmallBtn" onClick={() => onRetry(activeDoc)}>
              <ArrowClockwise />
              {t('Retry', 'إعادة المحاولة')}
            </button>
          )}
        </div>
      )}

      {(current.previewUrl || current.scan || current.file) && (
        <div className="nhControls">
          <button
            type="button"
            className="nhSmallBtn"
            disabled={current.status === 'uploading'}
            onClick={() => inputRef.current?.click()}
          >
            <UploadSimple />
            {t('Replace image', 'استبدال الصورة')}
          </button>
          {current.file && (
            <button
              type="button"
              className="nhSmallBtn"
              disabled={current.status === 'uploading'}
              onClick={() => onRetry(activeDoc)}
            >
              <ArrowClockwise />
              {t('Retry OCR', 'إعادة المسح')}
            </button>
          )}
          <button
            type="button"
            className="nhSmallBtn"
            disabled={current.status === 'uploading'}
            onClick={() => onRemove(activeDoc)}
          >
            <Trash />
            {t('Remove', 'إزالة')}
          </button>
        </div>
      )}
    </section>
  );
}
