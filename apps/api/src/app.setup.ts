import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json, type Request, type Response, type NextFunction } from 'express';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { ResponseUtil } from './common/utils/response.util';
const keys: Record<number, string> = {
  400: 'INVALID_INPUT',
  401: 'SESSION_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'IMAGE_TOO_LARGE',
  415: 'UNSUPPORTED_IMAGE',
  429: 'RATE_LIMITED',
};
@Catch()
class Errors implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp(),
      res = http.getResponse<Response>();
    const status = err instanceof HttpException ? err.getStatus() : 500;
    const reason = err instanceof HttpException ? err.getResponse() : null;
    const code =
      typeof reason === 'string' && /^[A-Z_]+$/.test(reason)
        ? reason
        : (keys[status] ?? 'INTERNAL_ERROR');
    res.status(status).json(ResponseUtil.error(code, status, code));
  }
}
export function setup(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  app.use(helmet(), cookieParser());
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (
      req.headers.origin &&
      req.headers.origin !== (process.env.APP_ORIGIN ?? req.protocol + '://' + req.get('host'))
    ) {
      return res.status(403).json(ResponseUtil.error('FORBIDDEN', 403, 'FORBIDDEN'));
    }
    next();
  });
  // 12 lists × 50 names × 150 UTF-16 units, including escaped JSON and field metadata.
  // Keep Nest's normal body limits on every other route.
  const parseSearch = json({ limit: '600kb' });
  app.use('/api/v1/hr/employees/search', (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST') return next();
    parseSearch(req, res, (err?: { status?: number }) => {
      if (!err) return next();
      const status = err.status === 413 ? 413 : 400;
      return res.status(status).json(ResponseUtil.error('INVALID_INPUT', status, 'INVALID_INPUT'));
    });
  });
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new Errors());
  return app;
}
