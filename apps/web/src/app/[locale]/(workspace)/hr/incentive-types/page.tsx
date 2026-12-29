import { titled } from '@/core/navigation';
import { IncentiveTypes } from '@/modules/hr';
export const generateMetadata = titled('/hr/incentive-types');
export default function Page() {
  return <IncentiveTypes />;
}
