import { titled } from '@/core/navigation';
import { PayrollYear } from '@/modules/payroll';
export const generateMetadata = titled('/payroll/runs');
export default function Page() {
  return <PayrollYear />;
}
