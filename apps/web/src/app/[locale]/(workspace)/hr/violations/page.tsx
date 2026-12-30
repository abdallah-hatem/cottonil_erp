import { titled } from '@/core/navigation';
import { Violations } from '@/modules/hr';
export const generateMetadata = titled('/hr/violations');
export default function Page() {
  return <Violations />;
}
