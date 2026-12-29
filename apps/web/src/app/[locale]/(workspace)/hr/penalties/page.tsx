import { titled } from '@/core/navigation';
import { Penalties } from '@/modules/hr';
export const generateMetadata = titled('/hr/penalties');
export default function Page() {
  return <Penalties />;
}
