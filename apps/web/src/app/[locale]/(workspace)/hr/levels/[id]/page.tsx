import { titled } from '@/core/navigation';
import { LevelRulesScreen } from '@/modules/hr';
export const generateMetadata = titled('/hr/levels/[id]');
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LevelRulesScreen key={id} id={id} />;
}
