import { titled } from '@/core/navigation';
import { Directory } from '@/modules/hr';
export const generateMetadata = titled('/hr/employees');
export default function Page() {
  return <Directory />;
}
