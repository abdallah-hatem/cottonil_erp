import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Cairo, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import '../globals.css';

/*
 * The Latin and mono faces fall back to Cairo, never to next/font's generated face: that one is
 * Arial, which has Arabic letters of its own, so Arabic text stopped there and never reached Cairo.
 * Both options are needed: Turbopack drops the generated face only when `fallback` is given.
 */
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['Cairo'],
});

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-arabic',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['Cairo'],
});

/** Pages name themselves (`core/navigation.ts` → `titled`); this is for the ways in. */
export const metadata = { title: 'Cottonil' };

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== 'en' && locale !== 'ar') notFound();
  const store = await cookies();
  const dark = store.get('cottonil_theme')?.value === 'dark';

  return (
    <html
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      className={`${jakarta.variable} ${cairo.variable} ${mono.variable}${dark ? ' dark' : ''}`}
    >
      <body>{children}</body>
    </html>
  );
}
