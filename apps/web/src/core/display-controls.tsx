'use client';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Icon } from '@/shared/icon';
import { useText } from '@/shared/locale';
import { isArabicPath } from './navigation';

export function Brand() {
  return (
    <div className="brand">
      <Image
        src="/cottonil.jpg"
        alt="Cottonil"
        width={600}
        height={600}
        unoptimized
        loading="eager"
      />
    </div>
  );
}

/** Keeps a display choice for a year, where the server reads it for the first paint. */
export function remember(cookie: string, value: string) {
  document.cookie = `${cookie}=${value}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Whether the page is in Arabic, read from its address. Keeps `<html>` in step, since the language
 * switch and Back can change the address without a new document.
 */
export function useAddressLanguage(): boolean {
  const ar = isArabicPath(usePathname());
  useLayoutEffect(() => {
    document.documentElement.lang = ar ? 'ar' : 'en';
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [ar]);
  return ar;
}

/** The theme lives on `<html>`; every toggle on the page reads it from there. */
function onThemeChange(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['class'] });
  return () => observer.disconnect();
}
const isDark = () => document.documentElement.classList.contains('dark');

/**
 * Theme and language, both remembered in cookies. The language switch keeps the page as it is
 * (what is typed stays); with `reload` it opens the address again, for pages with nothing to keep.
 */
export function DisplayControls({
  initialDark = false,
  reload = false,
}: {
  initialDark?: boolean;
  reload?: boolean;
}) {
  const { t, ar } = useText();
  const dark = useSyncExternalStore(onThemeChange, isDark, () => initialDark);

  function toggleTheme() {
    document.documentElement.classList.toggle('dark', !dark);
    remember('cottonil_theme', dark ? 'light' : 'dark');
  }
  function speak(arabic: boolean) {
    const lang = arabic ? 'ar' : 'en';
    remember('cottonil_lang', lang);
    if (arabic === ar) return;
    const { pathname, search } = window.location;
    const next = pathname.replace(/^\/(en|ar)(?=\/|$)/, '/' + lang) + search;
    if (reload) window.location.assign(next);
    else window.history.replaceState(null, '', next);
  }

  return (
    <>
      <button
        type="button"
        className="themeBtn"
        aria-pressed={dark}
        aria-label={
          dark
            ? t('Switch to light mode', 'التبديل إلى الوضع الفاتح')
            : t('Switch to dark mode', 'التبديل إلى الوضع الداكن')
        }
        onClick={toggleTheme}
      >
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
      <div className="language switch" dir="ltr">
        {[false, true].map((arabic) => (
          <button
            key={String(arabic)}
            type="button"
            className={ar === arabic ? 'on' : ''}
            aria-pressed={ar === arabic}
            onClick={() => speak(arabic)}
          >
            {arabic ? 'ع' : 'EN'}
          </button>
        ))}
      </div>
    </>
  );
}
