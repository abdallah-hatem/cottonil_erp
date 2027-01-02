'use client';
import { useRef, type ReactNode } from 'react';
import {
  documentKinds,
  fieldsRead,
  readableFields,
  type DocumentKind,
  type ScanResult,
} from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { useNewHireLabels, type ScanErrorKind } from './labels';

export interface SlotState {
  file: File | null;
  previewUrl: string | null;
  /** `expired`: the server dropped the scan's reference, but its readings still stand in the form. */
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
  /** Documents taking part in an unresolved conflict. */
  inConflict: readonly DocumentKind[];
  onUpload: (kind: DocumentKind, file: File) => void;
  onRetry: (kind: DocumentKind) => void;
  onRemove: (kind: DocumentKind) => void;
  hiddenMobile: boolean;
  /** Below the scanned documents. */
  children?: ReactNode;
}

export function DocumentPane({
  activeDoc,
  onSelectDoc,
  slots,
  inConflict,
  onUpload,
  onRetry,
  onRemove,
  hiddenMobile,
  children,
}: DocumentPaneProps) {
  const { t, docs, docHints, scanError } = useNewHireLabels();
  const inputRef = useRef<HTMLInputElement>(null);
  const current = slots[activeDoc];

  function statusSummary(kind: DocumentKind): string {
    const slot = slots[kind];
    if (slot.status === 'uploading') return t('Scanning locally…', 'جار المسح محلياً…');
    if (slot.status === 'expired') return t('Expired', 'منتهي الصلاحية');
    if (slot.status === 'error') {
      return slot.error === 'busy'
        ? t('Scanner busy', 'القارئ مشغول')
        : t('Scan failed', 'فشل المسح');
    }
    if (slot.status === 'ready' && slot.scan) {
      if (inConflict.includes(kind)) return t('Scanned · conflict', 'تم المسح · تعارض');
      const read = fieldsRead(kind, slot.scan);
      const total = readableFields[kind].length;
      return t(`Scanned · ${read}/${total} fields`, `تم المسح · ${read}/${total} حقول`);
    }
    return t('Optional · photo or PDF', 'اختياري · صورة أو PDF');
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
        {documentKinds.map((kind) => (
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
        id="nh-scan"
        type="file"
        accept="image/jpeg,image/png,application/pdf,.pdf"
        className="srOnly"
        // The visible upload button opens this input; hide it so it is not a second control.
        tabIndex={-1}
        aria-hidden="true"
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
            {docHints[activeDoc]}{' '}
            {t('JPEG, PNG or PDF, up to 8 MiB.', 'JPEG أو PNG أو PDF بحد أقصى 8 ميجابايت.')}
          </p>
          <button
            type="button"
            className="primary"
            disabled={current.status === 'uploading'}
            onClick={() => inputRef.current?.click()}
          >
            <Icon name="upload" />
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
              <Icon name="retry" />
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
            <Icon name="upload" />
            {t('Replace file', 'استبدال الملف')}
          </button>
          {/* A failed scan has its Retry beside the message above. */}
          {current.file && current.status !== 'error' && (
            <button
              type="button"
              className="nhSmallBtn"
              disabled={current.status === 'uploading'}
              onClick={() => onRetry(activeDoc)}
            >
              <Icon name="retry" />
              {t('Retry OCR', 'إعادة المسح')}
            </button>
          )}
          <button
            type="button"
            className="nhSmallBtn"
            disabled={current.status === 'uploading'}
            onClick={() => onRemove(activeDoc)}
          >
            <Icon name="trash" />
            {t('Remove', 'إزالة')}
          </button>
        </div>
      )}
      {children}
    </section>
  );
}
