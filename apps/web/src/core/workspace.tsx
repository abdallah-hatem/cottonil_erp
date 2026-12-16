'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Users, SignOut, CaretUp, CaretRight } from '@phosphor-icons/react';
import type { Session } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Arabic } from '@/shared/locale';

const logo = (
  <div className="brand">
    <Image
      src="/cottonil.jpg"
      alt="Cottonil"
      width={600}
      height={600}
      unoptimized
      loading="eager"
    />
  </div>
);
export function Workspace({ arabic, children }: { arabic: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const [ar, setAr] = useState(arabic);
  const [actor, setActor] = useState<Session | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const hr = t('Human resources', 'الموارد البشرية'),
    employees = t('Employees', 'الموظفون'),
    isNewHire = pathname.endsWith('/hr/employees/new'),
    employeesHref = '/' + (ar ? 'ar' : 'en') + '/hr/employees';
  useEffect(() => {
    const controller = new AbortController();
    function expire() {
      setActor(null);
      sessionChannel.current?.postMessage('invalidate');
    }
    const channel = new BroadcastChannel('cottonil-session');
    sessionChannel.current = channel;
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    channel.onmessage = () => {
      controller.abort();
      setActor(null);
    };
    window.addEventListener('pageshow', restore);
    window.addEventListener('session-expired', expire);
    api<Session>('auth/me', undefined, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setActor(r.data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setActor(null);
          if (e.message !== '401') setError('network');
        }
      });
    return () => {
      controller.abort();
      sessionChannel.current = null;
      channel.close();
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('session-expired', expire);
    };
  }, []);
  function language(value: boolean) {
    const lang = value ? 'ar' : 'en';
    document.documentElement.setAttribute('lang', lang);
    document.documentElement.setAttribute('dir', value ? 'rtl' : 'ltr');
    const nextPath = window.location.pathname.replace(/^\/(en|ar)(?=\/|$)/, '/' + lang);
    window.history.replaceState(null, '', nextPath + window.location.search);
    setAr(value);
  }
  const toggle = (
    <div className="language switch" dir="ltr">
      {[false, true].map((a) => (
        <button
          key={String(a)}
          className={ar === a ? 'on' : ''}
          aria-pressed={ar === a}
          onClick={() => language(a)}
        >
          {a ? 'ع' : 'EN'}
        </button>
      ))}
    </div>
  );
  async function authenticate(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (e) {
        const form = new FormData(e.currentTarget);
        setActor(
          (
            await api<Session>('auth/login', {
              email: form.get('email'),
              password: form.get('password'),
            })
          ).data,
        );
        sessionChannel.current?.postMessage('invalidate');
      } else {
        await api('auth/logout', {});
        sessionChannel.current?.postMessage('invalidate');
        setActor(null);
      }
    } catch (err) {
      setError(e && err instanceof Error && err.message === '401' ? 'credentials' : 'network');
    } finally {
      setBusy(false);
    }
  }
  const feedback = error && (
    <p role="alert">
      {error === 'credentials'
        ? t('Check your email and password.', 'تحقق من البريد وكلمة المرور.')
        : t('Request failed. Please retry.', 'تعذر إتمام الطلب. حاول مرة أخرى.')}
    </p>
  );
  if (!actor)
    return (
      <div className="signin">
        <div className="box">
          <div className="flex">
            {logo}
            <div className="grow" />
            {toggle}
          </div>
          {actor === undefined ? (
            <div className="skeleton" aria-label={t('Loading', 'جار التحميل')} />
          ) : (
            <form onSubmit={authenticate}>
              <h1>{t('Sign in', 'تسجيل الدخول')}</h1>
              <label>
                <span>
                  {t('Email', 'البريد الإلكتروني')}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
                <input
                  type="email"
                  autoComplete="username"
                  name="email"
                  placeholder={t('name@cottonil.com', 'name@cottonil.com')}
                  required
                  dir="ltr"
                />
              </label>
              <label>
                <span>
                  {t('Password', 'كلمة المرور')}
                  <span aria-hidden="true" className="req">
                    *
                  </span>
                </span>
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder={t('StrongPassword@123', 'StrongPassword@123')}
                  required
                />
              </label>
              {feedback}
              <button className="primary" disabled={busy}>
                {busy ? t('Signing in…', 'جار الدخول…') : t('Sign in', 'تسجيل الدخول')}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  const logout = (
    <button disabled={busy} aria-label={t('Sign out', 'خروج')} onClick={() => authenticate()}>
      <SignOut />
    </button>
  );
  return (
    <Arabic.Provider value={ar}>
      <aside>
        {logo}
        <small>{t('Workspace', 'مساحة العمل')}</small>
        <div className="group">
          <nav className="selected">
            <Users />
            <div className="grow">{hr}</div>
            <CaretUp />
          </nav>
          <Link className="navLink sub active" href={employeesHref} aria-current="page">
            {employees}
            <i className="dot" />
          </Link>
        </div>
        <div className="flex account">
          <div className="avatar">{actor.displayName.slice(0, 1)}</div>
          <b className="grow">{actor.displayName}</b>
          {logout}
        </div>
      </aside>
      <main>
        <div className="flex top">
          <div className="mobile">{logo}</div>
          <div className="flex crumb">
            {hr}
            <CaretRight className="arrow" />
            {isNewHire ? (
              <>
                <Link className="crumbLink" href={employeesHref}>
                  {employees}
                </Link>
                <CaretRight className="arrow" />
                <span>{t('New hire', 'تعيين موظف جديد')}</span>
              </>
            ) : (
              employees
            )}
          </div>
          <div className="grow" />
          {toggle}
          <div className="mobile">{logout}</div>
        </div>
        {feedback}
        {actor.permissions.includes('hr') ? (
          children
        ) : (
          <p role="alert">{t('HR access required.', 'يتطلب صلاحيات الموارد البشرية.')}</p>
        )}
      </main>
    </Arabic.Provider>
  );
}
