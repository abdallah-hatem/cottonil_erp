import { titled } from '@/core/navigation';
import { Departments } from '@/modules/hr';
export const generateMetadata = titled('/hr/departments');
export default function Page() {
  return <Departments />;
}
