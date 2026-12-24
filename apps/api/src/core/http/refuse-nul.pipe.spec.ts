import { RefuseNulPipe, holdsNul } from './refuse-nul.pipe';

test('a NUL is found in any text, key or value, at any depth', () => {
  for (const input of ['a\0', { name: '\0' }, { rules: [{ values: ['ok', 'b\0'] }] }, { 'k\0': 1 }])
    expect(holdsNul(input)).toBe(true);
  for (const input of [undefined, null, 0, true, '', 'مريم \n\t', { a: ['b', null, { c: 1 }] }])
    expect(holdsNul(input)).toBe(false);
});

test('a body nested thousands deep is read without running out of stack', () => {
  let body: unknown = 'end\0';
  for (let i = 0; i < 50_000; i++) body = [body];
  expect(holdsNul(body)).toBe(true);
});

test('bodies, queries and params are checked; what the app passes in is not', () => {
  const pipe = new RefuseNulPipe();
  for (const type of ['body', 'query', 'param'] as const)
    expect(() => pipe.transform('a\0', { type })).toThrow('INVALID_INPUT');
  const file = { buffer: Buffer.from([0, 0]), originalname: 'a\0' };
  expect(pipe.transform(file, { type: 'custom' })).toBe(file);
});
