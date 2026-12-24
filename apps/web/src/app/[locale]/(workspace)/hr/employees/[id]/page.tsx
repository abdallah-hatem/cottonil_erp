import { titled } from '@/core/navigation';
import { EmployeeDetails } from '@/modules/hr';
export const generateMetadata = titled('/hr/employees/[id]');
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeDetails id={id} />;
}
