import type { Metadata } from 'next';

/** The tab title of an address no page answers. */
export async function notFoundMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return { title: 'Cottonil · ' + (locale === 'ar' ? 'الصفحة غير موجودة' : 'Page not found') };
}
