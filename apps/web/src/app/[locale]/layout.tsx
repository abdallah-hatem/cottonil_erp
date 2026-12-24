import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Cairo, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import '../globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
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
