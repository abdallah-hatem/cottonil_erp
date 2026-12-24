import { cookies } from 'next/headers';
import { NotFoundPage } from '@/core/status-page';

// The server's 404 takes its title from here, the page the browser then draws from `[...missing]`.
export { notFoundMetadata as generateMetadata } from '@/core/not-found-metadata';

export default async function LocaleNotFound() {
  const store = await cookies();
  return <NotFoundPage initialDark={store.get('cottonil_theme')?.value === 'dark'} />;
}
