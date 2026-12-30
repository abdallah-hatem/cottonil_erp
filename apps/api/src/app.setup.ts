import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json, text, type Express, type Request, type Response, type NextFunction } from 'express';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { ResponseUtil } from './common/utils/response.util';
import { trustedProxy } from './core/auth';
import { ErrorsFilter, RefuseNulPipe } from './core/http';
import { fromMachinePort } from './machine-server';

export function setup(app: INestApplication) {
  const proxy = trustedProxy(process.env.TRUST_PROXY);
  if (proxy) (app.getHttpAdapter().getInstance() as Express).set('trust proxy', proxy);
  // ZK fingerprint machines push to fixed paths (ADMS), outside the API's prefix.
  app.setGlobalPrefix('api/v1', {
    exclude: ['iclock/cdata', 'iclock/getrequest', 'iclock/devicecmd'],
  });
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
  // The machines send their records as plain text. Each parser is wrapped, as above: Nest skips
  // its own JSON parser for every route when it finds one mounted bare.
  const parseMachine = text({ type: () => true, limit: '2mb' });
  app.use('/iclock', (req: Request, res: Response, next: NextFunction) => {
    // Only on the machines' own port (`machineServer`), never on the API's.
    if (!fromMachinePort(req))
      return res.status(404).json(ResponseUtil.error('NOT_FOUND', 404, 'NOT_FOUND'));
    parseMachine(req, res, next);
  });
  // An exported fingerprint log is read whole by the browser and sent as JSON.
  const parseImport = json({ limit: '6mb' });
  app.use(
    '/api/v1/hr/attendance-devices/import',
    (req: Request, res: Response, next: NextFunction) =>
      req.method === 'POST' ? parseImport(req, res, next) : next(),
  );
  app.useGlobalPipes(
    new RefuseNulPipe(),
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new ErrorsFilter());
  return app;
}
