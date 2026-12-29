'use client';
import { useRef, useState, type FormEvent } from 'react';
import { passwordMin, type Session } from '@cottonil/shared';
import { localName, useText } from '@/shared/locale';
import { passwordProblem, passwordProblemText } from '@/shared/password-rules';
import type { useSession } from './use-session';

type Field = 'current' | 'next' | 'again';

/**
 * The only screen for someone whose password is temporary (§5): they choose their own, or sign out.
 */
export function ChoosePassword({
  session,
  actor,
}: {
  session: ReturnType<typeof useSession>;
  actor: Session;
}) {
  const { t, ar } = useText();
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState({ current: '', next: '', again: '' });
  const [wrong, setWrong] = useState<{ field: Field | null; text: string } | null>(null);

  function refuse(field: Field | null, text: string) {
    setWrong({ field, text });
    const input = field && form.current?.elements.namedItem(field);
    if (input instanceof HTMLInputElement) input.focus();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (session.busy) return;
    const { current, next, again } = values;
    if (!current) return refuse('current', t('Enter your password.', 'أدخل كلمة المرور.'));
    const problem = passwordProblem(next);
    if (problem) return refuse('next', passwordProblemText(problem, t));
    const same = t(
      'Choose a password different from the temporary one.',
      'اختر كلمة مرور مختلفة عن المؤقتة.',
    );
    if (next === current) return refuse('next', same);
    if (next !== again)
      return refuse('again', t('The two passwords differ.', 'كلمتا المرور غير متطابقتين.'));
    setWrong(null);
    const refused = await session.changePassword(current, next);
    if (refused === 'CURRENT_PASSWORD_WRONG')
      refuse('current', t('This is not your password.', 'كلمة المرور هذه غير صحيحة.'));
    else if (refused === 'PASSWORD_SAME') refuse('next', same);
    else if (refused === 'LIMITED')
      refuse(
        null,
        t(
          'Too many attempts. Wait a minute, then try again.',
          'محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
        ),
      );
    else if (refused)
      refuse(null, t('Request failed. Please retry.', 'تعذر إتمام الطلب. حاول مرة أخرى.'));
  }

  const field = (name: Field) => ({
    name,
    value: values[name],
    problem: wrong?.field === name ? wrong.text : null,
    onChange: (text: string) => {
      setValues((now) => ({ ...now, [name]: text }));
      if (wrong) setWrong(null);
    },
  });
  return (
    <div className="box cpBox">
      <h1>{t('Choose your password', 'اختر كلمة المرور')}</h1>
      <p className="muted">
        {t(
          'The password you signed in with is temporary. Choose your own to continue.',
          'كلمة المرور التي دخلت بها مؤقتة. اختر كلمة مرور خاصة بك للمتابعة.',
        )}
      </p>
      <form ref={form} onSubmit={submit} noValidate>
        <PasswordField
          {...field('current')}
          label={t('Temporary password', 'كلمة المرور المؤقتة')}
          autoComplete="current-password"
          placeholder={t('The one you signed in with', 'التي سجلت الدخول بها')}
        />
        <PasswordField
          {...field('next')}
          label={t('New password', 'كلمة المرور الجديدة')}
          hint={t(`At least ${passwordMin} characters`, `${passwordMin} أحرف على الأقل`)}
          autoComplete="new-password"
          placeholder="StrongPassword@123"
        />
        <PasswordField
          {...field('again')}
          label={t('New password again', 'كلمة المرور الجديدة مرة أخرى')}
          autoComplete="new-password"
          placeholder="StrongPassword@123"
        />
        {wrong && !wrong.field ? <p role="alert">{wrong.text}</p> : null}
        {session.problem ? (
          <p role="alert">
            {t('Request failed. Please retry.', 'تعذر إتمام الطلب. حاول مرة أخرى.')}
          </p>
        ) : null}
        <button className="primary" disabled={session.busy}>
          {session.busy ? t('Saving…', 'جار الحفظ…') : t('Save and continue', 'حفظ ومتابعة')}
        </button>
        <button type="button" disabled={session.busy} onClick={() => void session.signOut()}>
          {t('Sign out', 'خروج')}
        </button>
      </form>
      <small className="cpWho">
        <bdi className="words">{actor.displayName}</bdi> ·{' '}
        <bdi className="words">{localName(actor.company, ar)}</bdi>
      </small>
    </div>
  );
}

function PasswordField({
  name,
  label,
  hint,
  value,
  problem,
  autoComplete,
  placeholder,
  onChange,
}: {
  name: Field;
  label: string;
  hint?: string;
  value: string;
  problem: string | null;
  autoComplete: string;
  placeholder: string;
  onChange: (text: string) => void;
}) {
  const id = `cp-${name}`;
  return (
    <div className="nhField">
      <label htmlFor={id}>
        <span>
          {label}
          <span aria-hidden="true" className="req">
            *
          </span>
        </span>
        {hint ? <span>{hint}</span> : null}
      </label>
      <input
        id={id}
        name={name}
        type="password"
        dir={value ? 'ltr' : undefined}
        required
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {problem ? (
        <p id={`${id}-problem`} className="ndError" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
