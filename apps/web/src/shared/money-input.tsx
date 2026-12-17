'use client';
import { useLayoutEffect, useReducer, useRef, useState } from 'react';
import {
  deleteAcrossComma,
  formatAmount,
  groupedEdit,
  parseMoney,
  pastableMoney,
} from '@cottonil/shared';
import { useText } from './locale';

/*
 * The only money field in the app (lint `cottonil-forms/money-input`). The parent holds integer
 * piastres or `null`; the field holds text. Thousands group live while typing with the caret kept
 * by digit count; two decimals are completed on blur (`8,000` → `8,000.00`). Arabic-Indic and
 * Persian digits read as Western, `٫` as the dot and `٬`/`,` as grouping in valid thousands
 * positions only. An edit that can never be valid — a second dot, a third decimal, a figure above
 * `Number.MAX_SAFE_INTEGER` piastres, a typed comma out of place (`125,`, `1,50`), `،`, or pasted or
 * dropped text holding a minus, letters or a misplaced comma — is refused and the field stays as
 * it was (spec default 6).
 */

function accepted(text: string): boolean {
  const bare = text.replace(/,/g, '');
  return bare === '' || bare === '.' || parseMoney(text) !== null;
}

export function MoneyInput({
  value,
  onChange,
  onBlur,
  placeholder,
  id,
  name,
  required = false,
  disabled = false,
  ariaLabel,
  ariaInvalid,
  ariaDescribedBy,
  currency = true,
  className,
}: {
  value: number | null;
  onChange: (next: number | null) => void;
  onBlur?: () => void;
  /** A valid example, e.g. `8,000.00`. */
  placeholder: string;
  id?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  /** Show the currency label inside the field. */
  currency?: boolean;
  className?: string;
}) {
  const { ar } = useText();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const keepSelectionOnMouseUp = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  // A refused comma stays explained until the field loses focus, so `125,5` read as `1,255` is never silent.
  const [commaHint, setCommaHint] = useState(false);
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  const display = value === null || !Number.isFinite(value) ? '' : formatAmount(value);
  // The draft shows only while it still means the parent's value, so a reset from outside wins.
  const text = draft !== null && parseMoney(draft) === value ? draft : display;

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (pendingCaret.current === null || !el) return;
    if (el.ownerDocument.activeElement === el) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
    }
    pendingCaret.current = null;
  });

  function apply(
    next: string,
    caret: number,
    previousCaret: number,
    previous: string,
    inserted?: string | null,
  ) {
    const edit = groupedEdit(next, caret, previous);
    if (edit && accepted(edit.text)) {
      pendingCaret.current = edit.caret;
      setDraft(edit.text);
      const parsed = parseMoney(edit.text);
      if (parsed !== value) onChange(parsed);
    } else {
      pendingCaret.current = previousCaret;
      if (inserted && /[,٬،]/.test(inserted)) setCommaHint(true);
    }
    rerender();
  }

  const label = ar ? 'ج.م' : 'EGP';
  const hintId = (id ?? name ?? ariaLabel ?? 'money') + '-comma-hint';
  const describedBy =
    [ariaDescribedBy, commaHint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div
      dir="ltr"
      className={[
        'moneyField',
        currency ? (ar ? 'moneyFieldEnd' : 'moneyFieldStart') : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {currency ? (
        <span className="moneyFieldLabel" aria-hidden="true">
          {label}
        </span>
      ) : null}
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="text"
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        className="moneyInput"
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={describedBy}
        value={text}
        onFocus={(e) => e.currentTarget.select()}
        onMouseDown={(e) => {
          keepSelectionOnMouseUp.current =
            e.currentTarget.ownerDocument.activeElement !== e.currentTarget;
        }}
        onMouseUp={(e) => {
          if (!keepSelectionOnMouseUp.current) return;
          keepSelectionOnMouseUp.current = false;
          e.preventDefault();
          e.currentTarget.select();
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text');
          if (!pastableMoney(pasted)) {
            e.preventDefault();
            if (/[,٬،]/.test(pasted)) setCommaHint(true);
          }
        }}
        onDrop={(e) => {
          if (!pastableMoney(e.dataTransfer.getData('text'))) e.preventDefault();
        }}
        onKeyDown={(e) => {
          pendingCaret.current = null;
          const el = e.currentTarget;
          const across = deleteAcrossComma(
            el.value,
            el.selectionStart ?? 0,
            el.selectionEnd ?? 0,
            e.key,
          );
          if (!across) return;
          e.preventDefault();
          apply(across.value, across.caret, el.selectionStart ?? 0, el.value);
        }}
        onChange={(e) => {
          const el = e.target;
          const caret = el.selectionStart ?? el.value.length;
          const previousCaret = Math.max(0, caret - (el.value.length - text.length));
          const inserted = (e.nativeEvent as InputEvent).data;
          if (typeof inserted === 'string' && inserted.length > 1 && !pastableMoney(inserted)) {
            pendingCaret.current = previousCaret;
            rerender();
            return;
          }
          apply(el.value, caret, previousCaret, text, inserted);
        }}
        onBlur={() => {
          setDraft(null);
          setCommaHint(false);
          onBlur?.();
        }}
      />
      {commaHint ? (
        <span id={hintId} className="moneyHint" role="status">
          {ar
            ? 'الفاصلة لتجميع الآلاف فقط — استخدم النقطة للكسور: 125.50'
            : 'Commas only group thousands — use a dot for decimals: 125.50'}
        </span>
      ) : null}
    </div>
  );
}
