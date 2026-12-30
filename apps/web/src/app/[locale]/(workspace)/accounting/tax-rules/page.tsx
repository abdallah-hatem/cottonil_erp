import { titled } from '@/core/navigation';
import { TaxRulesForm } from '@/modules/accounting';
export const generateMetadata = titled('/accounting/tax-rules');
export default function Page() {
  return <TaxRulesForm />;
}
