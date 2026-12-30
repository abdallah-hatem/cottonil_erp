import { titled } from '@/core/navigation';
import { PayrollRunScreen } from '@/modules/payroll';
export const generateMetadata = titled('/payroll/runs/2000-01');
export default async function Page({ params }: { params: Promise<{ month: string }> }) {
  const { month } = await params;
  return <PayrollRunScreen key={month} month={month} />;
}
