'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  displayNameMax,
  grants,
  passwordMin,
  type CompanyRef,
  type Grant,
  type UserAccount,
  type UserInput,
  type UserUpdate,
} from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';
import { Checkbox } from '@/shared/checkbox';
import { FormDialog } from '@/shared/form-dialog';
import { localName, useText } from '@/shared/locale';
import { passwordProblem, passwordProblemText } from '@/shared/password-rules';
import { CompanyPicker } from './company-picker';

type Field = 'company' | 'email' | 'displayName' | 'password';
interface Saved {
  onSaved: (user: UserAccount, message: string) => void;
  onClose: () => void;
}

/** One request at a time: `send` runs it once however often Save is pressed. */
function useSaving() {
  const { t } = useText();
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [wrong, setWrong] = useState<{ field: Field | null; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  // To the field that is wrong, or back to the button. Not while saving: they are disabled then.
  useEffect(() => {
    if (!wrong || saving) return;
    const input =
      wrong.field === 'company'
        ? formRef.current?.querySelector('[id$="-company"]')
        : wrong.field && formRef.current?.elements.namedItem(wrong.field);
    if (input instanceof HTMLElement) input.focus();
    else submitRef.current?.focus();
  }, [wrong, saving]);

  function read(error: unknown): { field: Field | null; text: string } {
    const code = error instanceof ApiError ? error.code : undefined;
    if (code === 'EMAIL_TAKEN')
      return {
        field: 'email',
        text: t('Another user already has this email.', 'يوجد مستخدم آخر بهذا البريد الإلكتروني.'),
      };
    if (code === 'COMPANY_NOT_FOUND')
      return {
        field: 'company',
        text: t(
          'This company no longer exists. Choose another.',
          'هذه الشركة لم تعد موجودة. اختر شركة أخرى.',
        ),
      };
    if (code === 'OWN_ACCOUNT')
      return {
        field: null,
        text: t(
          'You cannot do this to your own account. Ask another super admin.',
          'لا يمكنك فعل ذلك بحسابك. اطلبه من مسؤول عام آخر.',
        ),
      };
    if (error instanceof ApiError && error.status === 404)
      return {
        field: null,
        text: t('This user no longer exists.', 'هذا المستخدم لم يعد موجودًا.'),
      };
    return {
      field: null,
      text: t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
    };
  }
  async function send(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    setWrong(null);
    try {
      await work();
    } catch (error) {
      setWrong(read(error));
    } finally {
      running.current = false;
      setSaving(false);
    }
  }
  const busyLabel = t('Saving…', 'جار الحفظ…');
  return { saving, wrong, setWrong, send, dialog: { saving, busyLabel, formRef, submitRef } };
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="ndError" role="alert">
      {children}
    </p>
  );
}

/** Easy to read out: no 0/O or 1/l/I. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function suggestion() {
  // 55 letters: bytes from 220 up are thrown away, so every letter is as likely as the next.
  let out = '';
  while (out.length < 14)
    for (const byte of crypto.getRandomValues(new Uint8Array(24)))
      if (byte < 220 && out.length < 14) out += LETTERS[byte % 55];
  return out;
}

/** Shown as typed: the super admin has to pass it on. */
function TemporaryPassword({
  id,
  value,
  onChange,
  disabled,
  problem,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
  problem: string | null;
}) {
  const { t } = useText();
  return (
    <div className="nhField">
      <label htmlFor={`${id}-password`}>
        <span>
          {t('Temporary password', 'كلمة المرور المؤقتة')}
          <span aria-hidden="true" className="req">
            *
          </span>
        </span>
      </label>
      <input
        id={`${id}-password`}
        name="password"
        type="text"
        dir="ltr"
        required
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        placeholder="StrongPassword@123"
        disabled={disabled}
        aria-invalid={problem !== null || undefined}
        aria-describedby={`${id}-password-note`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex adPassword">
        {problem ? (
          <FieldError id={`${id}-password-note`}>{problem}</FieldError>
        ) : (
          <p id={`${id}-password-note`} className="ptNote">
            {t(
              `At least ${passwordMin} characters. Give it to them yourself: they choose their own when they sign in.`,
              `${passwordMin} أحرف على الأقل. سلّمها له بنفسك، وسيختار كلمة مروره عند تسجيل الدخول.`,
            )}
          </p>
        )}
        <button
          type="button"
          className="nhSmallBtn"
          disabled={disabled}
          onClick={() => onChange(suggestion())}
        >
          {t('Suggest one', 'اقتراح كلمة')}
        </button>
      </div>
    </div>
  );
}

/** Add a user, or change one: the company and the email are fixed once they are added. */
export function UserDialog({
  user,
  company: start,
  own,
  onSaved,
  onClose,
}: Saved & { user?: UserAccount; company: CompanyRef | null; own: boolean }) {
  const { t, ar } = useText();
  const id = useId();
  const { saving, wrong, setWrong, send, dialog } = useSaving();
  const [company, setCompany] = useState(start);
  const [email, setEmail] = useState(user?.email ?? '');
  const [name, setName] = useState(user?.displayName ?? '');
  const [access, setAccess] = useState<readonly Grant[]>(user?.permissions ?? []);
  const [superAdmin, setSuperAdmin] = useState(user?.superAdmin ?? false);
  const [password, setPassword] = useState('');

  const displayName = name.trim();
  const permissions = grants.filter((key) => access.includes(key));
  const changes: UserUpdate = user
    ? {
        ...(displayName !== user.displayName && { displayName }),
        ...(permissions.join() !== grants.filter((k) => user.permissions.includes(k)).join() && {
          permissions,
        }),
        ...(superAdmin !== user.superAdmin && { superAdmin }),
      }
    : {};
  const ready = user
    ? Boolean(displayName) && Object.keys(changes).length > 0
    : Boolean(company && email.trim() && displayName && password);

  function submit() {
    if (!ready) return;
    void send(async () => {
      if (user) {
        const { data } = await api<UserAccount>(`admin/users/${user.id}`, changes, undefined, {
          method: 'PATCH',
        });
        onSaved(data, t(`Saved ${data.displayName}.`, `تم حفظ ${data.displayName}.`));
        return;
      }
      if (!company) return;
      if (!/^\S+@\S+\.\S+$/.test(email.trim()))
        return setWrong({
          field: 'email',
          text: t('Enter an email like name@cottonil.com.', 'أدخل بريدًا مثل name@cottonil.com.'),
        });
      const problem = passwordProblem(password);
      if (problem) return setWrong({ field: 'password', text: passwordProblemText(problem, t) });
      const input: UserInput = {
        companyId: company.id,
        email: email.trim(),
        displayName,
        permissions,
        superAdmin,
        password,
      };
      const { data } = await api<UserAccount>('admin/users', input);
      onSaved(
        data,
        t(
          `Added ${data.displayName}. Give them the temporary password.`,
          `تمت إضافة ${data.displayName}. سلّمه كلمة المرور المؤقتة.`,
        ),
      );
    });
  }
  const clear = () => wrong && setWrong(null);
  const problem = (field: Field) => (wrong?.field === field ? wrong.text : null);
  const tick = (key: Grant, on: boolean) =>
    setAccess((now) => (on ? [...now, key] : now.filter((k) => k !== key)));

  return (
    <FormDialog
      title={
        user
          ? t(`Edit ${user.displayName}`, `تعديل ${user.displayName}`)
          : t('Add user', 'إضافة مستخدم')
      }
      submitLabel={user ? t('Save', 'حفظ') : t('Add', 'إضافة')}
      {...dialog}
      ready={ready}
      failure={wrong && !wrong.field ? wrong.text : null}
      onSubmit={submit}
      onClose={onClose}
    >
      {user ? (
        <dl className="adFixed">
          <div>
            <dt>{t('Company', 'الشركة')}</dt>
            <dd>
              <bdi className="words">{localName(user.company, ar)}</bdi>
            </dd>
          </div>
          <div>
            <dt>{t('Email', 'البريد الإلكتروني')}</dt>
            <dd>
              <bdi className="words" dir="ltr">
                {user.email}
              </bdi>
            </dd>
          </div>
        </dl>
      ) : (
        <>
          <div className="nhField" data-invalid={problem('company') ? '' : undefined}>
            <label htmlFor={`${id}-company`}>
              <span>
                {t('Company', 'الشركة')}
                <span aria-hidden="true" className="req">
                  *
                </span>
              </span>
            </label>
            <CompanyPicker
              id={`${id}-company`}
              value={company}
              placeholder={t('Choose a company', 'اختر شركة')}
              ariaDescribedBy={`${id}-company-note`}
              required
              disabled={saving}
              inDialog
              onChange={(next) => {
                setCompany(next);
                clear();
              }}
            />
            {problem('company') ? (
              <FieldError id={`${id}-company-note`}>{problem('company')}</FieldError>
            ) : (
              <p id={`${id}-company-note`} className="ptNote">
                {t(
                  'Choose carefully: the company and the email cannot change later.',
                  'اختر بعناية: لا يمكن تغيير الشركة أو البريد الإلكتروني لاحقًا.',
                )}
              </p>
            )}
          </div>
          <div className="nhField">
            <label htmlFor={`${id}-email`}>
              <span>
                {t('Email', 'البريد الإلكتروني')}
                <span aria-hidden="true" className="req">
                  *
                </span>
              </span>
            </label>
            <input
              id={`${id}-email`}
              name="email"
              type="email"
              dir="ltr"
              required
              autoComplete="off"
              maxLength={254}
              placeholder="name@cottonil.com"
              disabled={saving}
              aria-invalid={problem('email') !== null || undefined}
              aria-describedby={problem('email') ? `${id}-email-problem` : undefined}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clear();
              }}
            />
            {problem('email') ? (
              <FieldError id={`${id}-email-problem`}>{problem('email')}</FieldError>
            ) : null}
          </div>
        </>
      )}
      <div className="nhField">
        <label htmlFor={`${id}-name`}>
          <span>
            {t('Name', 'الاسم')}
            <span aria-hidden="true" className="req">
              *
            </span>
          </span>
          <span className="ndCount" aria-hidden="true">
            <bdi>
              {displayName.length}/{displayNameMax}
            </bdi>
          </span>
        </label>
        <input
          id={`${id}-name`}
          name="displayName"
          dir={name ? 'auto' : undefined}
          required
          autoComplete="off"
          maxLength={displayNameMax}
          placeholder={t('Mona Adel', 'منى عادل')}
          disabled={saving}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clear();
          }}
        />
      </div>
      <fieldset className="adGrants" disabled={saving}>
        <legend>{t('What they may do', 'ما يمكنه عمله')}</legend>
        {grants.map((key) => (
          <div key={key} className="adGrant">
            <Checkbox
              id={`${id}-${key}`}
              checked={superAdmin || access.includes(key)}
              disabled={saving || superAdmin}
              onCheckedChange={(on) => tick(key, on)}
            />
            <label htmlFor={`${id}-${key}`}>
              {key === 'hr'
                ? t(
                    'HR: employees, hiring, departments',
                    'الموارد البشرية: الموظفون والتعيين والأقسام',
                  )
                : key === 'payroll'
                  ? t(
                      'Payroll: monthly runs, pay preview, additions and deductions',
                      'الرواتب: المسيرات الشهرية ومعاينة الراتب والإضافات والخصومات',
                    )
                  : t(
                      'Accounting: payroll review, tax and insurance',
                      'الحسابات: مراجعة الرواتب والضرائب والتأمينات',
                    )}
            </label>
          </div>
        ))}
        <div className="adGrant">
          <Checkbox
            id={`${id}-super`}
            checked={superAdmin}
            disabled={saving || own}
            ariaDescribedBy={`${id}-super-note`}
            onCheckedChange={setSuperAdmin}
          />
          <label htmlFor={`${id}-super`}>
            {t('Super admin', 'مسؤول عام')}
            <small id={`${id}-super-note`}>
              {own
                ? t(
                    'You cannot take this from your own account.',
                    'لا يمكنك إزالة هذه الصلاحية من حسابك.',
                  )
                : t(
                    'Everything, in every company, including companies and users.',
                    'كل شيء في كل الشركات، بما في ذلك الشركات والمستخدمون.',
                  )}
            </small>
          </label>
        </div>
      </fieldset>
      {user ? null : (
        <TemporaryPassword
          id={id}
          value={password}
          disabled={saving}
          problem={problem('password')}
          onChange={(next) => {
            setPassword(next);
            clear();
          }}
        />
      )}
    </FormDialog>
  );
}

/** A new temporary password for someone who lost theirs: it signs them out everywhere. */
export function PasswordDialog({ user, onSaved, onClose }: Saved & { user: UserAccount }) {
  const { t } = useText();
  const id = useId();
  const { saving, wrong, setWrong, send, dialog } = useSaving();
  const [password, setPassword] = useState('');
  return (
    <FormDialog
      title={t(
        `Temporary password for ${user.displayName}`,
        `كلمة مرور مؤقتة لـ ${user.displayName}`,
      )}
      submitLabel={t('Set password', 'تعيين كلمة المرور')}
      {...dialog}
      ready={Boolean(password)}
      failure={wrong && !wrong.field ? wrong.text : null}
      onSubmit={() => {
        const problem = passwordProblem(password);
        if (problem) return setWrong({ field: 'password', text: passwordProblemText(problem, t) });
        void send(async () => {
          const { data } = await api<UserAccount>(`admin/users/${user.id}/password`, { password });
          onSaved(
            data,
            t(
              `Set a temporary password for ${data.displayName}. Give it to them.`,
              `تم تعيين كلمة مرور مؤقتة لـ ${data.displayName}. سلّمها له.`,
            ),
          );
        });
      }}
      onClose={onClose}
    >
      <p className="adText">
        {t(
          'Their old password stops working and they are signed out everywhere.',
          'ستتوقف كلمة المرور القديمة وسيتم تسجيل خروجه من كل الأجهزة.',
        )}
      </p>
      <TemporaryPassword
        id={id}
        value={password}
        disabled={saving}
        problem={wrong?.field === 'password' ? wrong.text : null}
        onChange={(next) => {
          setPassword(next);
          if (wrong) setWrong(null);
        }}
      />
    </FormDialog>
  );
}

/** Confirms ending someone's access, or giving it back. */
export function AccessDialog({ user, onSaved, onClose }: Saved & { user: UserAccount }) {
  const { t } = useText();
  const { wrong, send, dialog } = useSaving();
  const ending = user.isActive;
  const name = user.displayName;
  return (
    <FormDialog
      title={
        ending
          ? t(`Deactivate ${name}?`, `إيقاف حساب ${name}؟`)
          : t(`Reactivate ${name}?`, `إعادة تفعيل ${name}؟`)
      }
      submitLabel={ending ? t('Deactivate', 'إيقاف الحساب') : t('Reactivate', 'إعادة التفعيل')}
      {...dialog}
      danger={ending}
      failure={wrong?.text}
      onSubmit={() =>
        void send(async () => {
          const { data } = await api<UserAccount>(
            `admin/users/${user.id}`,
            { isActive: !ending } satisfies UserUpdate,
            undefined,
            { method: 'PATCH' },
          );
          onSaved(
            data,
            ending
              ? t(`Deactivated ${name}.`, `تم إيقاف حساب ${name}.`)
              : t(`Reactivated ${name}.`, `تمت إعادة تفعيل ${name}.`),
          );
        })
      }
      onClose={onClose}
    >
      <p className="adText">
        {ending
          ? t(
              'They are signed out at once and cannot sign in. What they did keeps their name, and you can reactivate them later.',
              'سيتم تسجيل خروجه فورًا ولن يتمكن من الدخول. يبقى اسمه على ما قام به، ويمكنك إعادة تفعيله لاحقًا.',
            )
          : t(
              'They can sign in again with the password they had.',
              'سيتمكن من تسجيل الدخول مرة أخرى بكلمة المرور نفسها.',
            )}
      </p>
    </FormDialog>
  );
}
