import { HttpException, Logger, type ArgumentsHost } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErrorsFilter } from './errors.filter';

const nationalId = '00000000000042';

function run(err: unknown, request: object = {}) {
  const sent: { status?: number; body?: { error?: string } } = {};
  const response = {
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: { error?: string }) {
      sent.body = body;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'POST',
        originalUrl: `/api/v1/hr/employees/x?q=${nationalId}`,
        body: { nationalId },
        route: { path: '/api/v1/hr/employees/:id' },
        ...request,
      }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  new ErrorsFilter().catch(err, host);
  const logged = log.mock.calls.map((call) => call.map(String));
  log.mockRestore();
  return { ...sent, logged };
}

test('Prisma failure logged without the value that caused it', () => {
  // The message quotes the value, on a line that looks like a stack frame.
  const err = new Prisma.PrismaClientKnownRequestError(
    `Raw query failed: invalid value\n    at "${nationalId}"\n    at Mona (${nationalId})`,
    { code: 'P2010', clientVersion: 'test' },
  );
  const { status, body, logged } = run(err);
  expect([status, body?.error]).toEqual([500, 'INTERNAL_ERROR']);
  expect(logged).toHaveLength(1);
  const [line, stack] = logged[0];
  expect(line).toBe('POST /api/v1/hr/employees/:id 500 PrismaClientKnownRequestError P2010');
  expect(stack).toContain('errors.filter.spec');
  expect(logged.flat().join('\n')).not.toMatch(new RegExp(nationalId + '|Mona|invalid value'));
});

test('any 5xx is logged; a refusal is not', () => {
  expect(run(new HttpException('SCANNER_DOWN', 503)).logged[0][0]).toBe(
    'POST /api/v1/hr/employees/:id 503 HttpException SCANNER_DOWN',
  );
  for (const status of [400, 401, 403, 404, 409, 413, 429])
    expect(run(new HttpException('REFUSED', status)).logged).toEqual([]);
});

test('free text never passes for a name or a code, and a thrown value is not printed', () => {
  const err = Object.assign(new Error('x'), { name: `Bad ${nationalId}`, code: 'Mona Adel' });
  expect(run(err, { route: undefined }).logged[0][0]).toBe(
    'POST (no route) 500 UnknownError INTERNAL_ERROR',
  );
  expect(run(`failed for ${nationalId}`).logged).toEqual([
    ['POST /api/v1/hr/employees/:id 500 UnknownError INTERNAL_ERROR', ''],
  ]);
});

test('a stack that does not hold its message gives no frames', () => {
  const err = new Error('first');
  err.message = 'changed';
  err.stack = `Error: ${nationalId}\n    at ${nationalId}`;
  expect(run(err).logged[0][1]).toBe('');
});

test("a body the parser refuses keeps its 4xx: too large is BODY_TOO_LARGE, not an image's code", () => {
  const refused = (status: number, type: string) =>
    Object.assign(new Error('refused'), { status, type });
  const answer = (err: unknown) => {
    const { status, body, logged } = run(err);
    return [status, body?.error, logged.length];
  };
  expect(answer(refused(413, 'entity.too.large'))).toEqual([413, 'BODY_TOO_LARGE', 0]);
  expect(answer(refused(415, 'encoding.unsupported'))).toEqual([415, 'INVALID_INPUT', 0]);
  expect(answer(new HttpException('IMAGE_TOO_LARGE', 413))).toEqual([413, 'IMAGE_TOO_LARGE', 0]);
  // A status on an ordinary error is not a refusal.
  expect(answer(Object.assign(new Error('x'), { status: 404 }))).toEqual([
    500,
    'INTERNAL_ERROR',
    1,
  ]);
});
