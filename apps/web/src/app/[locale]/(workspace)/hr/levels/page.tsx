import { titled } from '@/core/navigation';
import { Levels } from '@/modules/hr';
export const generateMetadata = titled('/hr/levels');
export default function Page() {
  return <Levels />;
}
