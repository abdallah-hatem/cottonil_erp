'use client';
import { useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';
import { isArabicPath } from '@/core/navigation';
import { ErrorScreen, type RouteError } from '@/core/status-page';
import { Arabic } from '@/shared/locale';
import './globals.css';

/**
 * The root layout itself failed, so this draws the whole document: the app's colours, the device's
 * fonts (the web fonts come from the layout) and nothing that needs the server.
 */
export default function GlobalError(props: RouteError) {
  const ar = isArabicPath(usePathname() ?? '');
  useLayoutEffect(() => {
    const dark = /(?:^|; )cottonil_theme=dark(?:;|$)/.test(document.cookie);
    document.documentElement.classList.toggle('dark', dark);
  }, []);
  return (
    <html lang={ar ? 'ar' : 'en'} dir={ar ? 'rtl' : 'ltr'}>
      <body style={{ fontFamily: 'system-ui, sans-serif' }}>
        <title>{ar ? 'Cottonil · حدث خطأ ما' : 'Cottonil · Something went wrong'}</title>
        <div className="statusPage">
          <main>
            <Arabic.Provider value={ar}>
              <ErrorScreen {...props} />
            </Arabic.Provider>
          </main>
        </div>
      </body>
    </html>
  );
}
