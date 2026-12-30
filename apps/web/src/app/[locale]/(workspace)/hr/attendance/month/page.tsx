import { titled } from '@/core/navigation';
import { AttendanceMonthSheet } from '@/modules/hr';
export const generateMetadata = titled('/hr/attendance/month');
export default function Page() {
  return <AttendanceMonthSheet />;
}
