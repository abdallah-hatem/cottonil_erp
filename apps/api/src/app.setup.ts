import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json, type Express, type Request, type Response, type NextFunction } from 'express';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { ResponseUtil } from './common/utils/response.util';
import { trustedProxy } from './core/auth';
import { ErrorsFilter, RefuseNulPipe } from './core/http';

export function setup(app: INestApplication) {
  const proxy = trustedProxy(process.env.TRUST_PROXY);
  if (proxy) (app.getHttpAdapter().getInstance() as Express).set('trust proxy', proxy);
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
    return parseSearch(req, res, next);
  });
  app.useGlobalPipes(
    new RefuseNulPipe(),
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new ErrorsFilter());
  return app;
}
