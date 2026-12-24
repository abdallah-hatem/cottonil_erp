'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';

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
  const [actor, setActor] = useState(initialActor);
  const [checking, setChecking] = useState(!initialActor);
  const [problem, setProblem] = useState<SessionProblem | null>(null);
  const [busy, setBusy] = useState(false);
  // The same facts for callbacks, which outlive the render they were made in.
  const step = useRef<'in' | 'checking' | 'out'>(initialActor ? 'in' : 'checking');
  const channel = useRef<BroadcastChannel | null>(null);
  const check = useRef<AbortController | null>(null);

  /** The answer is known: `next` is signed in, or nobody is. */
  const settle = useCallback((next: Session | null) => {
    check.current?.abort();
    step.current = next ? 'in' : 'out';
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
        if (!controller.signal.aborted) settle(data);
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
    // Another tab signed in or out: drop what this one shows at once, then ask who is signed in.
    tabs.onmessage = () => {
      if (step.current === 'in') {
        step.current = 'checking';
        setActor(null);
        setProblem(null);
        setChecking(true);
      }
      ask();
    };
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
    if (step.current === 'checking') ask();
    return () => {
      check.current?.abort();
      channel.current = null;
      tabs.close();
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('session-expired', expire);
    };
  }, [ask, settle]);

  /** Runs a sign-in or sign-out, then settles on its answer and tells the other tabs. */
  async function change(send: () => Promise<Session | null>, refused: SessionProblem) {
    setBusy(true);
    setProblem(null);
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
  };
}
