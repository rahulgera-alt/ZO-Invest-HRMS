import { requireViewer } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";

/** Hire (Keka's applicant tracking system). HR runs it; managers raise requisitions; everyone can refer. */
export default async function HireLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Hire" />;
  return <div className="ta hire">{children}</div>;
}
