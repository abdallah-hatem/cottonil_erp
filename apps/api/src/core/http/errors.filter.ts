import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ResponseUtil } from '../../common/utils/response.util';
import { crashReport } from './crash-log';

const keys: Record<number, string> = {
  400: 'INVALID_INPUT',
  401: 'SESSION_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'IMAGE_TOO_LARGE',
  415: 'UNSUPPORTED_IMAGE',
  429: 'RATE_LIMITED',
};

/**
 * The status of a body Express's parser refused (too large, an unknown encoding), or null. It
 * throws a plain error with its own `type` and a 4xx `status`, not one of Nest's exceptions.
 */
function refusedBody(err: unknown): number | null {
  if (!(err instanceof Error)) return null;
  const { type, status } = err as Error & { type?: unknown; status?: unknown };
  const refused = typeof type === 'string' && typeof status === 'number';
  return refused && status >= 400 && status < 500 ? status : null;
}

function answer(err: unknown): { status: number; code: string } {
  if (err instanceof HttpException) {
    const status = err.getStatus();
    const reason = err.getResponse();
    const coded = typeof reason === 'string' && /^[A-Z_]+$/.test(reason);
    return { status, code: coded ? reason : (keys[status] ?? 'INTERNAL_ERROR') };
  }
  const refused = refusedBody(err);
  if (refused) return { status: refused, code: refused === 413 ? 'BODY_TOO_LARGE' : keys[400] };
  return { status: 500, code: 'INTERNAL_ERROR' };
}

/** Every failure as the envelope with a stable code. A 5xx is our bug, so it is also logged. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorsFilter.name);

  catch(err: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const { status, code } = answer(err);
    if (status >= 500) {
      const { line, stack } = crashReport(err, http.getRequest<Request>(), status, code);
      this.logger.error(line, stack);
    }
    http
      .getResponse<Response>()
      .status(status)
      .json(ResponseUtil.error(code, status, code));
  }
}
