'use client';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Permission, Session } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { Arabic, useText } from '@/shared/locale';
import { NotFound } from '@/shared/not-found';
import { PageTitle } from '@/shared/page-title';
import { TabOwner } from '@/shared/tab-store';
import { ChoosePassword } from './choose-password';
import { CompanyName } from './company-name';
import { Brand, DisplayControls, useAddressLanguage } from './display-controls';
import { homeFor, locate, tabTitle } from './navigation';
import { MenuDrawer, SideMenu, useMenuGroups, type MenuGroups } from './side-menu';
import { SessionContext } from './session-context';
import { StatusPage } from './status-page';
import { useSession, type SessionProblem } from './use-session';

/**
 * The frame of every signed-in screen: who is signed in, the menu and the top bar. `initialActor`
 * is read on the server, so the first paint already shows that person's screen; when the server
 * could not tell, a neutral page stands in until the browser has asked (never the sign-in form).
 */
export function Workspace({
  initialActor = null,
  initialDark = false,
  initialClosed = '',
  children,
}: {
  initialActor?: Session | null;
  initialDark?: boolean;
  /** The `cottonil_menu` cookie: the menu groups folded away. */
  initialClosed?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const ar = useAddressLanguage();
  const session = useSession(initialActor);
  const { actor } = session;
  const here = locate(pathname);
  const home = actor && homeFor(actor.permissions, ar);
  const groups = useMenuGroups(initialClosed);
  const locked = Boolean(actor?.mustChangePassword);
  const onward =
    actor && !here && !locked ? homeFor(actor.permissions, ar, pathname.split('/')[2]) : null;

  // The server titles each page; this keeps the title right when the language switches in place.
  useEffect(() => {
    const title = tabTitle(pathname);
    if (document.title !== title) document.title = title;
  }, [pathname]);
  // A way in (`/en`) has no screen of its own: on to the first area. `core/landing.tsx` does this
  // on the server when it can; this is for whoever has just signed in or renewed a session here.
  useEffect(() => {
    if (onward) router.replace(onward);
  }, [onward, router]);

  let view: ReactNode;
  if (!actor && !session.checking) view = <SignIn session={session} initialDark={initialDark} />;
  else if (actor && locked)
    view = (
      <StatusPage initialDark={initialDark}>
        <ChoosePassword session={session} actor={actor} />
      </StatusPage>
    );
  else if (!actor || onward)
    view = (
      <StatusPage initialDark={initialDark}>
        <Opening problem={session.problem} onRetry={session.retry} />
        {/* On the server this is the redirect itself (`core/landing.tsx`). */}
        {onward && children}
      </StatusPage>
    );
  else if (!here)
    view = (
      <StatusPage initialDark={initialDark}>
        <NoAccess session={session} />
      </StatusPage>
    );
  else
    view = (
      // By person and company: nothing typed or filtered in one company is there in the next.
      <TabOwner key={actor.userId + actor.tenantId} id={`${actor.userId}:${actor.tenantId}`}>
        <Shell
          actor={actor}
          session={session}
          home={home}
          groups={groups}
          initialDark={initialDark}
        >
          {children}
        </Shell>
      </TabOwner>
    );
  return <Arabic.Provider value={ar}>{view}</Arabic.Provider>;
}

type SessionState = ReturnType<typeof useSession>;

function Problem({ problem }: { problem: SessionProblem | null }) {
  const { t } = useText();
  if (!problem) return null;
  return (
    <p role="alert">
      {problem === 'credentials'
        ? t('Check your email and password.', 'تحقق من البريد وكلمة المرور.')
        : problem === 'limited'
          ? t(
              'Too many attempts. Wait a minute, then try again.',
              'محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
            )
          : t('Request failed. Please retry.', 'تعذر إتمام الطلب. حاول مرة أخرى.')}
    </p>
  );
}

/** Not known yet who is signed in, or on the way to the first area. */
function Opening({ problem, onRetry }: { problem: SessionProblem | null; onRetry: () => void }) {
  const { t } = useText();
  if (!problem)
    return (
      <p className="opening" role="status">
        {t('Opening…', 'جار الفتح…')}
      </p>
    );
  return (
    <div className="box empty notFound">
      <h1>{t('Could not open the system', 'تعذر فتح النظام')}</h1>
      <Problem problem={problem} />
      <button type="button" className="primary" onClick={onRetry}>
        {t('Retry', 'إعادة المحاولة')}
      </button>
    </div>
  );
}

function SignIn({ session, initialDark }: { session: SessionState; initialDark: boolean }) {
  const { t } = useText();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void session.signIn(String(form.get('email')), String(form.get('password')));
  }
  return (
    <div className="signin">
      <div className="box">
        <div className="flex">
          <Brand />
          <div className="grow" />
          <DisplayControls initialDark={initialDark} />
        </div>
        <form onSubmit={submit}>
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
              dir="ltr"
            />
          </label>
          <Problem problem={session.problem} />
          <button className="primary" disabled={session.busy}>
            {session.busy ? t('Signing in…', 'جار الدخول…') : t('Sign in', 'تسجيل الدخول')}
          </button>
        </form>
      </div>
    </div>
  );
}

/**
 * The refusal: for a page whose grant the operator lacks (`needs`), with the way to their own first
 * page, or for someone with no area at all, with sign out.
 */
function NoAccess({
  session,
  needs,
  home = null,
}: {
  session: SessionState;
  needs?: Permission;
  home?: string | null;
}) {
  const { t, ar } = useText();
  const label = home && locate(home)?.page.label[ar ? 'ar' : 'en'];
  return (
    <div className="box empty notFound">
      <h1>
        {needs
          ? t('You cannot open this page', 'لا يمكنك فتح هذه الصفحة')
          : t('You do not have access yet', 'ليست لديك صلاحيات بعد')}
      </h1>
      {needs && (
        <p role="alert">
          {needs === 'admin'
            ? t('Super admin access required.', 'يتطلب صلاحيات المسؤول العام.')
            : needs === 'payroll'
              ? t('Payroll access required.', 'يتطلب صلاحيات الرواتب.')
              : needs === 'accounting'
                ? t('Accounting access required.', 'يتطلب صلاحيات الحسابات.')
                : t('HR access required.', 'يتطلب صلاحيات الموارد البشرية.')}
        </p>
      )}
      {home ? (
        <Link className="actionLink primary" href={home}>
          {t(`Go to ${label}`, `الذهاب إلى ${label}`)}
        </Link>
      ) : (
        <>
          <p>
            {t(
              'Ask the system administrator to give your account access, then sign in again.',
              'اطلب من مسؤول النظام منح حسابك الصلاحية، ثم سجّل الدخول مرة أخرى.',
            )}
          </p>
          {!needs && <Problem problem={session.problem} />}
          <button
            type="button"
            className="primary"
            disabled={session.busy}
            onClick={() => void session.signOut()}
          >
            {t('Sign out', 'خروج')}
          </button>
          {!needs && session.actor && <small className="words">{session.actor.company.name}</small>}
        </>
      )}
    </div>
  );
}

function Shell({
  actor,
  session,
  home,
  groups,
  initialDark,
  children,
}: {
  actor: Session;
  session: SessionState;
  home: string | null;
  groups: MenuGroups;
  initialDark: boolean;
  children: ReactNode;
}) {
  const { t, ar } = useText();
  const here = locate(usePathname())!;
  // The record a page shows (its name), as the breadcrumb's last step.
  const [pageTitle, setPageTitle] = useState<string | null>(null);
  const { area, page, under } = here;
  const lang = ar ? 'ar' : 'en';
  const allowed = actor.permissions.includes(area.grant);
  const menu = { actor, groups, busy: session.busy, onSignOut: () => void session.signOut() };
  const feedback = <Problem problem={session.problem} />;
  return (
    <>
      <aside>
        <Brand />
        <SideMenu {...menu} />
      </aside>
      <main>
        <div className="flex top">
          <MenuDrawer {...menu} feedback={feedback} />
          <div className="mobile">
            <Brand />
          </div>
          {allowed && (
            <div className="flex crumb">
              {area.label[lang]}
              <Icon name="caretRight" className="arrow" />
              {under ? (
                <>
                  <Link className="crumbLink" href={`/${lang}${page.path}`}>
                    {page.label[lang]}
                  </Link>
                  <Icon name="caretRight" className="arrow" />
                  <span dir="auto">{(under.record && pageTitle) || under.label[lang]}</span>
                </>
              ) : (
                page.label[lang]
              )}
            </div>
          )}
          <div className="grow" />
          <CompanyName actor={actor} session={session} home={`/${lang}${page.path}`} />
          <DisplayControls initialDark={initialDark} />
        </div>
        {feedback}
        {session.moved && (
          <div className="coMoved" role="status">
            <p>
              {t(
                `You are now in ${actor.company.name}. Anything you had not saved here was not saved.`,
                `أنت الآن في ${actor.company.name}. ما لم تحفظه هنا لم يُحفظ.`,
              )}
            </p>
            <button
              type="button"
              aria-label={t('Dismiss', 'إخفاء الرسالة')}
              onClick={session.dismissMoved}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {allowed ? (
          <PageTitle.Provider value={setPageTitle}>
            <SessionContext.Provider value={{ ...session, actor }}>
              {children}
            </SessionContext.Provider>
          </PageTitle.Provider>
        ) : under?.record ? (
          // A record page answers "not found" without the grant, so it never confirms the record.
          <NotFound
            back={
              home
                ? { href: home, label: t('Go to the start page', 'الذهاب إلى صفحة البداية') }
                : undefined
            }
          />
        ) : (
          <NoAccess session={session} needs={area.grant} home={home} />
        )}
      </main>
    </>
  );
}
