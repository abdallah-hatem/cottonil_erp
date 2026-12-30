import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import type { Express } from 'express';

/** Requests that came in on the fingerprint machines' own port. */
const machineRequests = new WeakSet<IncomingMessage>();

/** Whether a request came in on the machines' port: `/iclock` answers no other (`setup`). */
export const fromMachinePort = (req: IncomingMessage) => machineRequests.has(req);

/**
 * A second listener for the ZK fingerprint machines (ADMS), on a port of its own. It serves
 * `/iclock/*` and nothing else, so opening it to the factory network never opens the API; the API's
 * port in turn refuses `/iclock`. The protocol has no password: this port must never be reachable
 * from the internet (README, Fingerprint machine port).
 */
export function machineServer(app: INestApplication): Server {
  const api = app.getHttpAdapter().getInstance() as Express;
  return createServer((req, res) => {
    if (!req.url?.startsWith('/iclock/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('NOT FOUND');
      return;
    }
    machineRequests.add(req);
    api(req, res);
  });
}
