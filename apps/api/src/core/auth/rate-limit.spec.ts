import { trustedProxy } from './rate-limit';

test('no proxy is trusted unless TRUST_PROXY says loopback, and anything wider stops the start', () => {
  for (const value of [undefined, '', ' ', 'false', '0']) expect(trustedProxy(value)).toBeNull();
  expect(trustedProxy('loopback')).toBe('loopback');
  // `true` or a hop count would believe whatever address a caller sends.
  for (const value of ['true', '1', '2', '*', '10.0.0.0/8', 'uniquelocal'])
    expect(() => trustedProxy(value)).toThrow('TRUST_PROXY');
});
