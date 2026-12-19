import { EmployeeDetails } from '@/modules/hr';
export const metadata = { title: 'Cottonil · Employee' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeDetails id={id} />;
}
