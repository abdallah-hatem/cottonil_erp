import { titled } from '@/core/navigation';
import { Incentives } from '@/modules/hr';
export const generateMetadata = titled('/hr/incentives');
export default function Page() {
  return <Incentives />;
}
