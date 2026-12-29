import { titled } from '@/core/navigation';
import { Payslip } from '@/modules/payroll';
export const generateMetadata = titled('/payroll/runs/2000-01/[employeeId]');
export default async function Page({
  params,
}: {
  params: Promise<{ month: string; employeeId: string }>;
}) {
  const { month, employeeId } = await params;
  return <Payslip month={month} employeeId={employeeId} />;
}
