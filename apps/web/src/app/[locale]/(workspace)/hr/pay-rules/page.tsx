import { titled } from '@/core/navigation';
import { PayRulesForm } from '@/modules/hr';
export const generateMetadata = titled('/hr/pay-rules');
export default function Page() {
  return <PayRulesForm />;
}
