import { titled } from '@/core/navigation';
import { NewHire } from '@/modules/hr';
export const generateMetadata = titled('/hr/employees/new');
export default function Page() {
  return <NewHire />;
}
