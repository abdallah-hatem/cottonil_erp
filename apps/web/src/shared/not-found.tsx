import Link from 'next/link';
import { Icon } from './icon';
import { useText } from './locale';

/**
 * The not-found screen. By default for a record page: shown for an unknown record and, so a
 * record's existence is never confirmed, for an operator without access to the page (§2). With
 * `address`, for an address no page answers.
 */
export function NotFound({
  back,
  address = false,
}: {
  back?: { href: string; label: string };
  address?: boolean;
}) {
  const { t, ar } = useText();
  return (
    <section className="box empty notFound" aria-labelledby="not-found-title">
      {address && (
        <p className="statusCode" aria-hidden="true">
          404
        </p>
      )}
      <h1 id="not-found-title">{t('Page not found', 'الصفحة غير موجودة')}</h1>
      <p>
        {address
          ? t(
              'There is no page at this address. Check it for a typing mistake.',
              'لا توجد صفحة بهذا العنوان. تأكد من كتابته بشكل صحيح.',
            )
          : t(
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
