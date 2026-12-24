import type { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';

const HOUR = 60 * 60 * 1000;

afterEach(() => jest.useRealTimers());

test('expired sessions are purged every hour until the app stops, and a failed purge does not stop the next', async () => {
  jest.useFakeTimers();
  const purgeExpired = jest
    .fn()
    .mockRejectedValueOnce(new Error('database away'))
    .mockResolvedValue({ count: 0 });
  const service = new AuthService({ purgeExpired } as unknown as AuthRepository);
  service.onModuleInit();
  await jest.advanceTimersByTimeAsync(HOUR - 1);
  expect(purgeExpired).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(purgeExpired).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(HOUR);
  expect(purgeExpired).toHaveBeenCalledTimes(2);
  service.onModuleDestroy();
  await jest.advanceTimersByTimeAsync(2 * HOUR);
  expect(purgeExpired).toHaveBeenCalledTimes(2);
});
