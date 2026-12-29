import { titled } from '@/core/navigation';
import { Companies } from '@/modules/admin';
export const generateMetadata = titled('/admin/companies');
export default function Page() {
  return <Companies />;
}
