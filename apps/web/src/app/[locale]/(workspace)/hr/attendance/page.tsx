import { titled } from '@/core/navigation';
import { DailyAttendance } from '@/modules/hr';
export const generateMetadata = titled('/hr/attendance');
export default function Page() {
  return <DailyAttendance />;
}
