import '../api/test/test-policy.cjs';
import { defineConfig } from '@playwright/test';
const schema = new URL(process.env.DATABASE_URL ?? 'file:///').searchParams.get('schema');
if (!/^test_[a-f0-9]{32}$/.test(schema ?? '')) throw Error('Use pnpm smoke');
const baseURL = 'http://127.0.0.1:3000';
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL },
  projects: [
    {
      name: 'desktop-en',
      grepInvert: /Arabic phone/,
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone-ar',
      grep: /Arabic phone/,
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'ar-EG',
      },
    },
  ],
  webServer: [
    { command: 'pnpm --filter api start', env: { APP_ORIGIN: baseURL }, port: 4201 },
    { command: 'pnpm exec next start --hostname 127.0.0.1 --port 3000', url: baseURL },
  ],
});
