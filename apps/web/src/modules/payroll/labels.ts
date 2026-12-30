import type { PayItemKind } from '@cottonil/shared';
import { useText } from '@/shared/locale';

/**
 * How a pay item kind reads (§4), on the types screen. Arabic uses the school ERP's
 * pair everywhere: إضافة / الإضافات and خصم / الخصومات, as in the screen's name.
 */
export function useKindText() {
  const { t } = useText();
  return {
    name: (kind: PayItemKind) =>
      kind === 'ADDITION' ? t('Addition', 'إضافة') : t('Deduction', 'خصم'),
    hint: (kind: PayItemKind) =>
      kind === 'ADDITION'
        ? t('Adds to net pay', 'يضاف إلى صافي الراتب')
        : t('Taken from net pay', 'يخصم من صافي الراتب'),
  };
}
