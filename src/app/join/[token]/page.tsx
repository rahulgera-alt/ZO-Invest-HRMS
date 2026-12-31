import { backendData } from "@/lib/backend";
import { inr } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { Toaster } from "@/components/toast";
import { PortalRespond, PortalUpload } from "@/components/onboarding/onb-ui";

export const metadata = { title: "Your offer · ZOInvest", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type PortalData = {
  firstName: string;
  designation?: string | null;
  stage: "preboarding" | "offer_released" | "offer_accepted" | "offer_declined" | "hired" | "archived";
  offer?: { ctc: string; joiningDate: string; letter: string } | null;
  docs: Array<{ name: string; required: boolean; status: "pending" | "uploaded" | "verified" | "rejected"; fileName?: string; note?: string }>;
  welcome?: string;
};

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = token.length >= 20
    ? await backendData<PortalData | null>(`/api/hrms/public/join/${encodeURIComponent(token)}`, { skipAuth: true }).catch(() => null)
    : null;
  const live = c && !["hired", "archived"].includes(c.stage);
  return (
    <div className="join">
      <div className="join-card card">
        <div className="logo" style={{ margin: "0 0 14px" }}>ZO</div>
        {!live ? (
          <><h1>This link no longer works</h1><p className="muted">{c?.stage === "hired" ? "You are all set. Sign in to the HRMS with the details HR shares with you." : "Please contact the ZOInvest HR team for a new link."}</p></>
        ) : (
          <>
            <h1>Hi {c.firstName}, welcome to ZOInvest</h1>
            <p className="muted">{c.welcome || "Welcome to ZOInvest!"}</p>
            <div className="join-steps">
              <span className={c.offer ? "done" : "cur"}>1. Offer</span>
              <span className={c.stage === "offer_accepted" ? "done" : c.offer ? "cur" : ""}>2. Accept</span>
              <span className={c.docs.filter((d) => d.required).every((d) => d.status === "uploaded" || d.status === "verified") ? "done" : "cur"}>3. Documents</span>
            </div>
            <h2>Your offer</h2>
            {!c.offer ? <p className="muted">Your offer letter will appear here once HR releases it. You can upload your documents in the meantime.</p> : (
              <>
                <div className="join-meta"><span>CTC <b>{inr(c.offer.ctc)}</b></span><span>Joining <b>{fD(c.offer.joiningDate)}</b></span>{c.designation ? <span>Role <b>{c.designation}</b></span> : null}</div>
                <div className="onb-letter">{c.offer.letter}</div>
                {c.stage === "offer_released" ? <PortalRespond token={token} /> : c.stage === "offer_accepted" ? <div className="ex-banner" style={{ background: "var(--ok-soft)" }}><b>You accepted this offer.</b> We look forward to seeing you on {fD(c.offer.joiningDate)}.</div>
                  : c.stage === "offer_declined" ? <div className="ex-banner">You declined this offer. Contact HR if you change your mind.</div> : null}
              </>
            )}
            <h2>Documents</h2>
            <p className="muted small">PDF or image, up to 4 MB each. Only the HR team can see them.</p>
            <div className="card">
              {c.docs.map((d, i) => (
                <div key={i} className="ap">
                  <div className={`avatar ${d.status === "verified" ? "ok" : ""}`}>{d.status === "verified" ? "✓" : d.status === "rejected" ? "!" : "•"}</div>
                  <div><div className="who">{d.name} {d.required ? <span style={{ color: "var(--bad)" }}>*</span> : <span className="muted small">(optional)</span>}</div>
                    <div className="det"><span>{({ pending: "Not uploaded", uploaded: `Uploaded · ${d.fileName ?? ""}`, verified: "Verified by HR", rejected: "Please upload again" })[d.status]}</span></div>
                    {d.status === "rejected" && d.note ? <div className="nt">{d.note}</div> : null}</div>
                  {d.status !== "verified" ? <PortalUpload token={token} index={i} /> : <span />}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <Toaster />
    </div>
  );
}
