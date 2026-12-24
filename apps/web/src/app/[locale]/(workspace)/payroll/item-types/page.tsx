import { titled } from '@/core/navigation';
import { PayItemTypes } from '@/modules/payroll';
export const generateMetadata = titled('/payroll/item-types');
export default function Page() {
  return <PayItemTypes />;
}
