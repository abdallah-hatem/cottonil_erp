import { readdirSync } from 'node:fs';

/*
 * An address without a language (`/`, `/hr/employees`, a mistyped one) opens in the language chosen
 * last (`cottonil_lang`, written by the language switch), else in English. Not the API, Next's own
 * files, or the files in `public/` (read here, so a new one is never redirected).
 */
const files = [...readdirSync(new URL('./public', import.meta.url)), 'favicon.ico', 'robots.txt'];
const own = files.map((name) => name.replace(/[^\w-]/g, '\\$&')).join('|');
const noLanguage = `/:first((?!(?:en|ar|api|_next|__next[^/]*|${own})(?:/|$))[^/]+)/:rest*`;
const chosen = [{ type: 'cookie', key: 'cottonil_lang', value: 'ar' }];

const config = {
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/', has: chosen, destination: '/ar', permanent: false },
      { source: '/', destination: '/en', permanent: false },
      { source: noLanguage, has: chosen, destination: '/ar/:first/:rest*', permanent: false },
      { source: noLanguage, destination: '/en/:first/:rest*', permanent: false },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: (process.env.API_ORIGIN || 'http://127.0.0.1:4201') + '/api/v1/:path*',
      },
    ];
  },
};
export default config;
