import { titled } from '@/core/navigation';
import { AttendanceDevices } from '@/modules/hr';
export const generateMetadata = titled('/hr/attendance/devices');
export default function Page() {
  return <AttendanceDevices />;
}
