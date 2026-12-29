'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@cottonil/shared';
import { api, ApiError, workIn } from '@/lib/api';

/** Why a sign-in, sign-out or session check did not go through. */
export type SessionProblem = 'credentials' | 'limited' | 'network';

const is = (error: unknown, status: number) => error instanceof ApiError && error.status === status;
const problemOf = (error: unknown): SessionProblem => (is(error, 429) ? 'limited' : 'network');

/**
 * Who is signed in, kept in step across tabs.
 * - `checking`: not known yet. The server could not tell (`lib/server-session.ts`) or another tab
 *   changed the session, so `auth/me` is asked, which renews an expired access token first. The
 *   sign-in form belongs only to "no actor and not checking": the API has refused both tokens.
 * - A check that fails for another reason (offline, 429) stays `checking` with a `problem`; `retry`
 *   asks again.
 */
export function useSession(initialActor: Session | null) {
  const [actor, setActor] = useState(() => {
    // Before any screen under this one asks for its data.
    workIn(initialActor?.tenantId ?? null);
    return initialActor;
  });
  const [checking, setChecking] = useState(!initialActor);
  const [problem, setProblem] = useState<SessionProblem | null>(null);
  const [busy, setBusy] = useState(false);
  /** The company changed under this tab, so what it showed or held is gone. */
  const [moved, setMoved] = useState(false);
  // The same facts for callbacks, which outlive the render they were made in.
  const step = useRef<'in' | 'checking' | 'out' | 'leaving'>(initialActor ? 'in' : 'checking');
  const last = useRef(initialActor);
  const channel = useRef<BroadcastChannel | null>(null);
  const check = useRef<AbortController | null>(null);

  /** The answer is known: `next` is signed in, or nobody is. */
  const settle = useCallback((next: Session | null) => {
    check.current?.abort();
    step.current = next ? 'in' : 'out';
    last.current = next;
    workIn(next?.tenantId ?? null);
    setActor(next);
    setChecking(false);
    setProblem(null);
  }, []);

  const ask = useCallback(() => {
    check.current?.abort();
    const controller = new AbortController();
    check.current = controller;
    api<Session>('auth/me', undefined, controller.signal).then(
      ({ data }) => {
        if (controller.signal.aborted) return;
        const before = last.current;
        if (before?.userId === data.userId && before.tenantId !== data.tenantId) setMoved(true);
        settle(data);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (is(error, 401)) settle(null);
        // Someone already at the sign-in form is not interrupted by a check they did not start.
        else if (step.current === 'checking') setProblem(problemOf(error));
      },
    );
  }, [settle]);

  useEffect(() => {
    const tabs = new BroadcastChannel('cottonil-session');
    channel.current = tabs;
    // Another tab signed in or out, or changed the company: drop what this one shows at once, then
    // ask who is signed in, and where.
    function recheck() {
      if (step.current === 'leaving') return;
      if (step.current === 'in') {
        step.current = 'checking';
        setActor(null);
        setProblem(null);
        setChecking(true);
      }
      ask();
    }
    tabs.onmessage = recheck;
    /** Asks without taking the screen away: the answer changes the menu and pages if it has to. */
    function regrant() {
      if (step.current === 'in') ask();
    }
    function expire() {
      // Only the tab that held a session tells the others, so their own checks never echo.
      if (step.current === 'in') tabs.postMessage('invalidate');
      settle(null);
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener('pageshow', restore);
    window.addEventListener('session-expired', expire);
    window.addEventListener('company-changed', recheck);
    window.addEventListener('access-changed', regrant);
    if (step.current === 'checking') ask();
    return () => {
      check.current?.abort();
      channel.current = null;
      tabs.close();
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('session-expired', expire);
      window.removeEventListener('company-changed', recheck);
      window.removeEventListener('access-changed', regrant);
    };
  }, [ask, settle]);

  /** Runs a sign-in or sign-out, then settles on its answer and tells the other tabs. */
  async function change(send: () => Promise<Session | null>, refused: SessionProblem) {
    setBusy(true);
    setProblem(null);
    setMoved(false);
    try {
      settle(await send());
      channel.current?.postMessage('invalidate');
    } catch (error) {
      setProblem(is(error, 401) ? refused : problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return {
    actor,
    checking,
    problem,
    busy,
    moved,
    dismissMoved: () => setMoved(false),
    /** Asks again without taking the screen away: a name on it may have changed. */
    refresh: ask,
    retry: () => {
      setProblem(null);
      ask();
    },
    signIn: (email: string, password: string) =>
      change(
        async () => (await api<Session>('auth/login', { email, password })).data,
        'credentials',
      ),
    signOut: () =>
      change(async () => {
        await api('auth/logout', {});
        return null;
      }, 'network'),
    /**
     * Works in another company from here on, and opens `path` there. A full load, so nothing read
     * or typed in the company being left is carried over. A refusal leaves the screen as it was.
     */
    async switchCompany(companyId: string, path: string) {
      setBusy(true);
      setProblem(null);
      try {
        await api<Session>('auth/company', { companyId });
        step.current = 'leaving';
        check.current?.abort();
        setActor(null);
        setChecking(true);
        channel.current?.postMessage('invalidate');
        window.location.assign(path);
      } catch (error) {
        setProblem(problemOf(error));
        setBusy(false);
      }
    },
    /** `null` once changed, else why not: the API's error code, `LIMITED` or `FAILED`. */
    async changePassword(currentPassword: string, newPassword: string): Promise<string | null> {
      setBusy(true);
      try {
        const { data } = await api<Session>('auth/password', { currentPassword, newPassword });
        settle(data);
        channel.current?.postMessage('invalidate');
        return null;
      } catch (error) {
        if (is(error, 429)) return 'LIMITED';
        return (error instanceof ApiError && error.code) || 'FAILED';
      } finally {
        setBusy(false);
      }
    },
  };
}
