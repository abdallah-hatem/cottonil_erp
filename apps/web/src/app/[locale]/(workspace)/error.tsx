'use client';
import { ErrorScreen, type RouteError } from '@/core/status-page';

/** A screen that crashed: the shell around it stays. */
export default function WorkspaceError(props: RouteError) {
  return <ErrorScreen {...props} />;
}
