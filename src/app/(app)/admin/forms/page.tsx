import Link from "next/link";
import { empMap, getContentState, getCoreState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { resolveResponse } from "@/app/actions/forms";
import { fmtDateTime } from "@/components/ui";
import { initials } from "@/lib/initials";

export const metadata = { title: "Form responses" };

export default async function FormResponses({ searchParams }: { searchParams: Promise<{ tab?: string; show?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const tab = sp.tab === "finance" ? "finance" : "feedback";
  const show = sp.show === "all" ? "all" : sp.show === "resolved" ? "resolved" : "new";
  const [{ formResponses }, { employees }] = await Promise.all([getContentState(), getCoreState()]);
  const em = empMap(employees);
  const rows = formResponses
    .filter((r) => r.form === tab && (show === "all" || r.status === show))
    .slice(0, 300)
    .map((r) => {
      const who = r.employeeId ? em.get(r.employeeId) : undefined;
      const by = r.resolvedById ? em.get(r.resolvedById) : undefined;
      return { r, name: who?.displayName ?? null, code: who?.code ?? null, email: who?.email ?? null, by: by?.displayName ?? null };
    });
  const open = (f: string) => formResponses.filter((c) => c.form === f && c.status === "new").length;
  const q = (o: Record<string, string>) => `/admin/forms?${new URLSearchParams({ tab, show, ...o })}`;

  return (
    <>
      <div className="fr-tabs">
        <Link href="/admin/forms?tab=feedback" className={tab === "feedback" ? "on" : ""}>Feedback Box{open("feedback") ? <span>{open("feedback")}</span> : null}</Link>
        <Link href="/admin/forms?tab=finance" className={tab === "finance" ? "on" : ""}>Finance queries{open("finance") ? <span>{open("finance")}</span> : null}</Link>
        <div className="sp" />
        {(["new", "resolved", "all"] as const).map((s) => <Link key={s} href={q({ show: s })} className={`fr-chip ${show === s ? "on" : ""}`}>{s === "new" ? "Open" : s === "resolved" ? "Resolved" : "All"}</Link>)}
        <Link href={tab === "feedback" ? "/forms/feedback" : "/forms/finance"} className="btn out">Open form ↗</Link>
      </div>

      {rows.length ? (
        <div className="fr-list">
          {rows.map(({ r, name, code, email, by: byName }) => (
            <div key={r.id} id={`r-${r.id}`} className="card fr-item">
              <div className="avatar">{name ? initials(name) : "?"}</div>
              <div className="fr-body">
                <div className="fr-top">
                  <b>{name ?? "Anonymous"}</b>
                  {name ? <span className="muted">{code}{email ? ` · ${email}` : ""}</span> : null}
                  {tab === "feedback" ? <><span className="pill pri">{r.data.category}</span><span className="pill">To: {r.data.to}</span></> : <span className="pill">Employee ID: {r.data.employeeCode}</span>}
                  <span className="faint small" style={{ marginLeft: "auto" }}>{fmtDateTime(r.createdAt)}</span>
                </div>
                <p className="fr-msg">{tab === "feedback" ? r.data.message : r.data.query}</p>
                {r.fileId ? <a className="fr-file" href={`/api/files/${r.fileId}`} target="_blank" rel="noopener noreferrer">📎 Attachment</a> : null}
                {r.status === "resolved" ? (
                  <div className="fr-res"><span className="pill ok">Resolved</span> by {byName ?? "HR"}{r.resolvedAt ? `, ${fmtDateTime(r.resolvedAt)}` : ""}{r.reply ? <> · “{r.reply}”</> : null}</div>
                ) : (
                  <form action={resolveResponse} className="fr-act">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="reply" maxLength={2000} placeholder={tab === "finance" ? "Note (optional), e.g. replied by email" : "Note for the record (optional)"} />
                    <button className="btn pri">Mark resolved</button>
                  </form>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : <div className="card empty">No {show === "new" ? "open " : show === "resolved" ? "resolved " : ""}{tab === "feedback" ? "feedback" : "finance queries"} yet.</div>}
    </>
  );
}
