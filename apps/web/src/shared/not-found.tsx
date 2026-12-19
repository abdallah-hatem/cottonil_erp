import Link from 'next/link';
import { Icon } from './icon';
import { useText } from './locale';

/**
 * The not-found screen for a record page: shown for an unknown record and, so a record's existence
 * is never confirmed, for an operator without access to the page (§2).
 */
export function NotFound({ back }: { back?: { href: string; label: string } }) {
  const { t, ar } = useText();
  return (
    <section className="box empty notFound" aria-labelledby="not-found-title">
      <h1 id="not-found-title">{t('Page not found', 'الصفحة غير موجودة')}</h1>
      <p>
        {t(
          'This record does not exist, or you do not have access to it.',
          'هذا السجل غير موجود، أو ليست لديك صلاحية للوصول إليه.',
        )}
      </p>
      {back && (
        <Link className="nhBackLink" href={back.href}>
          <Icon name={ar ? 'caretRight' : 'caretLeft'} />
          {back.label}
        </Link>
      )}
    </section>
  );
}
