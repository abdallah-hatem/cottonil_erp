import { titled } from '@/core/navigation';
import { Users } from '@/modules/admin';
export const generateMetadata = titled('/admin/users');
export default function Page() {
  return <Users />;
}
