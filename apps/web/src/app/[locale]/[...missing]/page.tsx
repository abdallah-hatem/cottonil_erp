import { notFound } from 'next/navigation';

export { notFoundMetadata as generateMetadata } from '@/core/not-found-metadata';

/** Any address under a language that no route answers: `[locale]/not-found.tsx`, with a 404. */
export default function MissingPage(): never {
  notFound();
}
