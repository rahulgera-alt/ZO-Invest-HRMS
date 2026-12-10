import Link from "next/link";
import { I } from "@/components/icons";

/** Apps Script previewBar(): shown when a manager or HR opens someone else's Me pages. */
export function PreviewBar({ name, self, admin, tab }: { name: string; self: boolean; admin: boolean; tab: string }) {
  if (self) return null;
  return (
    <div className={`pbar ${admin ? "adm" : ""}`}>
      <I.me />
      <span>{admin
        ? <>Admin view of <b>{name}</b>&apos;s HRMS. Use the ⋮ menu on any day to Regularize attendance or Request Leave.</>
        : <>You are previewing <b>{name}</b>&apos;s attendance and leave.</>}</span>
      <Link className="btn-w" href={`/me/${tab}`}>Exit preview</Link>
    </div>
  );
}
