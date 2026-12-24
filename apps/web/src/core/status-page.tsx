'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Arabic, useText } from '@/shared/locale';
import { NotFound } from '@/shared/not-found';
import { Brand, DisplayControls, useAddressLanguage } from './display-controls';

/** A page outside the shell: the wordmark, theme and language on top, one message in the middle. */
export function StatusPage({
  initialDark,
  reload,
  children,
}: {
  initialDark?: boolean;
  reload?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="statusPage">
      <header className="flex">
        <Brand />
        <div className="grow" />
        <DisplayControls initialDark={initialDark} reload={reload} />
      </header>
      <main>{children}</main>
    </div>
  );
}

/** An address no page answers, signed in or not, in the address's language. */
export function NotFoundPage({ initialDark }: { initialDark: boolean }) {
  const ar = useAddressLanguage();
  return (
    <Arabic.Provider value={ar}>
      <StatusPage initialDark={initialDark} reload>
        <NotFound
          address
          back={
            ar
              ? { href: '/ar', label: 'الذهاب إلى صفحة البداية' }
              : { href: '/en', label: 'Go to the start page' }
          }
        />
      </StatusPage>
    </Arabic.Provider>
  );
}

/** What Next.js hands an `error.tsx`. */
export interface RouteError {
  error: unknown;
  retry: () => void;
}

/** A page that crashed. Says so in the page's language, never why: only a reference for the log. */
export function ErrorScreen({ error, retry }: RouteError) {
  const { t, ar } = useText();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const digest = error instanceof Error && 'digest' in error ? String(error.digest) : '';
  return (
    <section className="box empty notFound" aria-labelledby="error-title">
      <h1 id="error-title" ref={heading} tabIndex={-1}>
        {t('Something went wrong', 'حدث خطأ ما')}
      </h1>
      <p>
        {t(
          'This page could not be shown. Try again, and tell the system administrator if it keeps happening.',
          'تعذر عرض هذه الصفحة. حاول مرة أخرى، وأبلغ مسؤول النظام إذا تكرر ذلك.',
        )}
      </p>
      <div className="flex statusActions">
        <button type="button" className="primary" onClick={() => retry()}>
          {t('Try again', 'حاول مرة أخرى')}
        </button>
        {/* A full load, so nothing of the failed page is reused. */}
        <a className="nhBackLink" href={ar ? '/ar' : '/en'}>
          {t('Go to the start page', 'الذهاب إلى صفحة البداية')}
        </a>
      </div>
      {digest && (
        <small>
          {t('Reference', 'الرقم المرجعي')}: <bdi dir="ltr">{digest}</bdi>
        </small>
      )}
    </section>
  );
}

/** The same screen when the shell itself could not be shown. */
export function ErrorPage(props: RouteError) {
  const ar = useAddressLanguage();
  return (
    <Arabic.Provider value={ar}>
      <StatusPage reload>
        <ErrorScreen {...props} />
      </StatusPage>
    </Arabic.Provider>
  );
}
