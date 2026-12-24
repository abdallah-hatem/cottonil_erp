'use client';
import { ErrorPage, type RouteError } from '@/core/status-page';

/** The shell crashed: the whole page says so. */
export default function LocaleError(props: RouteError) {
  return <ErrorPage {...props} />;
}
