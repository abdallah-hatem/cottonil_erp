import type { Request } from 'express';

/** An identifier the code sets (`PrismaClientKnownRequestError`, `P2002`, `ECONNREFUSED`), never free text. */
const IDENTIFIER = /^[A-Za-z][\w.-]{0,79}$/;
const FRAME = /^\s+at \S/;

function identifier(...candidates: unknown[]): string | undefined {
  return candidates.find((c): c is string => typeof c === 'string' && IDENTIFIER.test(c));
}

/**
 * The stack's frames without its message. A Prisma message quotes the query and its values (names,
 * national IDs) over several lines, and a value may even look like a frame, so everything up to the
 * end of the message is cut before the frames are read. A stack that does not hold the message
 * gives no frames rather than a guess.
 */
function frames(err: Error): string[] {
  const stack = typeof err.stack === 'string' ? err.stack : '';
  const start = err.message ? stack.indexOf(err.message) : 0;
  if (start === -1) return [];
  return stack
    .slice(start + err.message.length)
    .split('\n')
    .filter((line) => FRAME.test(line));
}

/**
 * What an unexpected failure leaves in the log: the method, the route's pattern, the error's name
 * and code, and where it happened. Never the error's message, the address as sent, its query or
 * the body, because any of them can hold a person's data.
 */
export function crashReport(
  err: unknown,
  req: Pick<Request, 'method'> & { route?: { path?: unknown } },
  status: number,
  answered: string,
): { line: string; stack: string } {
  const pattern = req.route?.path;
  const route = typeof pattern === 'string' ? pattern : '(no route)';
  const { name, code, errorCode } = (err instanceof Error ? err : {}) as {
    name?: unknown;
    code?: unknown;
    errorCode?: unknown;
  };
  return {
    line: [
      `${req.method} ${route}`,
      status,
      identifier(name) ?? 'UnknownError',
      identifier(code, errorCode, answered) ?? 'INTERNAL_ERROR',
    ].join(' '),
    stack: err instanceof Error ? frames(err).join('\n') : '',
  };
}
