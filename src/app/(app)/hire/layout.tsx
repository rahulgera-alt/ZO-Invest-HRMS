import { Suspense } from "react";
import { requireViewer } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { HireBar } from "@/components/hire/hire-bar";

/** Hire (Keka's applicant tracking system) runs as its own app: purple bar, its own menu, + New. */
export default async function HireLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Hire" />;
  return (
    <div className="ta hire">
      <Suspense fallback={<div className="hb" />}><HireBar isAdmin={v.isPeopleAdmin} isManager={v.isManager} /></Suspense>
      {children}
    </div>
  );
}
