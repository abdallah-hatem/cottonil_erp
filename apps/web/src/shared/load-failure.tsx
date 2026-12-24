'use client';
import { Icon } from './icon';
import { useText } from './locale';

/** What failed to load, and Retry. */
export function LoadFailure({ text, again }: { text: string; again: () => void }) {
  const { t } = useText();
  return (
    <div role="alert" className="empty">
      <p>{text}</p>
      <button type="button" onClick={again}>
        <Icon name="retry" />
        {t('Retry', 'إعادة المحاولة')}
      </button>
    </div>
  );
}
