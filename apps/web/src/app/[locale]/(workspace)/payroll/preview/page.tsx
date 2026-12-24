import { titled } from '@/core/navigation';
import { PayPreview } from '@/modules/payroll';
export const generateMetadata = titled('/payroll/preview');
export default function Page() {
  return <PayPreview />;
}
