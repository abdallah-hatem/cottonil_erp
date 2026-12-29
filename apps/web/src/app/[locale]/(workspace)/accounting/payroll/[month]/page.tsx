import { titled } from '@/core/navigation';
import { AccountingPayrollMonthScreen } from '@/modules/accounting';
export const generateMetadata = titled('/accounting/payroll/2000-01');
export default async function Page({ params }: { params: Promise<{ month: string }> }) {
  const { month } = await params;
  return <AccountingPayrollMonthScreen key={month} month={month} />;
}
