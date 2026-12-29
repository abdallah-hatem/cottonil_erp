import { titled } from '@/core/navigation';
import { AccountingPayrollList } from '@/modules/accounting';
export const generateMetadata = titled('/accounting/payroll');
export default function Page() {
  return <AccountingPayrollList />;
}
