"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { submitFeedback, submitFinanceQuery } from "@/app/actions/forms";
import { FEEDBACK_CATEGORIES, FEEDBACK_TO } from "@/lib/form-constants";

const Req = () => <span className="gf-req">*</span>;
const Err = ({ m }: { m?: string[] }) => (m?.[0] ? <div className="gf-err">{m[0]}</div> : null);

function Done({ text, again }: { text: string; again: () => void }) {
  return (
    <div className="gf-card gf-done">
      <div className="gf-tick">✓</div>
      <h3>Response recorded</h3>
      <p>{text}</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
        <button type="button" className="btn out" onClick={again}>Submit another response</button>
        <Link href="/" className="btn pri">Back to Home</Link>
      </div>
    </div>
  );
}

export function FeedbackForm({ email }: { email: string | null }) {
  const [state, action, pending] = useActionState(submitFeedback, undefined);
  const [n, setN] = useState(0);
  const f = state?.fieldErrors ?? {};
  const val = state?.values ?? {};
  if (state?.ok && n === 0) return <Done text={state.ok} again={() => setN(1)} />;
  return (
    <form action={(fd) => { setN(0); return action(fd); }} className="gf" key={n}>
      <div className="gf-card gf-head">
        <h1>ZOInvest Feedback Box</h1>
        <p>We value your inputs and want to create a space for open and constructive feedback. Use this form to share feedback about anyone or anything within the organisation: their performance, collaboration, a word of appreciation, or areas for improvement.</p>
        <p>All inputs are reviewed directly by the people you choose below, so your feedback is heard and considered.</p>
        <div className="gf-note">Your feedback is <b>anonymous</b> unless you choose to include your name.</div>
      </div>

      <div className="gf-card">
        <label className="gf-check"><input type="checkbox" name="share" defaultChecked={val.share === "on"} /> Include my name{email ? ` (${email})` : ""} with this feedback</label>
        <div className="gf-hint">Leave unticked to stay anonymous: your name is not stored with the response.</div>
      </div>

      <fieldset className="gf-card">
        <legend className="gf-q">With whom do you want to share this feedback or concern? <Req /></legend>
        {FEEDBACK_TO.map((o) => <label key={o} className="gf-radio"><input type="radio" name="to" value={o} required defaultChecked={val.to === o} /> {o}</label>)}
        <Err m={f.to} />
      </fieldset>

      <div className="gf-card">
        <label className="gf-q" htmlFor="fb-cat">Category of your feedback <Req /></label>
        <select id="fb-cat" name="category" required defaultValue={val.category ?? ""} className="gf-select">
          <option value="" disabled>Choose</option>
          {FEEDBACK_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <Err m={f.category} />
      </div>

      <div className="gf-card">
        <label className="gf-q" htmlFor="fb-msg">Please describe your feedback or concern in detail <Req /></label>
        <textarea id="fb-msg" name="message" required minLength={10} maxLength={4000} rows={6} placeholder="Your answer" defaultValue={val.message} className="gf-text" />
        <Err m={f.message} />
      </div>

      {state?.error ? <div className="gf-err" style={{ margin: "0 0 12px" }}>{state.error}</div> : null}
      <div className="gf-foot"><button className="btn pri" disabled={pending}>{pending ? "Submitting…" : "Submit"}</button><button type="reset" className="gf-clear">Clear form</button></div>
    </form>
  );
}

export function FinanceForm({ code, name, email }: { code: string; name: string; email: string | null }) {
  const [state, action, pending] = useActionState(submitFinanceQuery, undefined);
  const [n, setN] = useState(0);
  const f = state?.fieldErrors ?? {};
  const val = state?.values ?? {};
  if (state?.ok && n === 0) return <Done text={state.ok} again={() => setN(1)} />;
  return (
    <form action={(fd) => { setN(0); return action(fd); }} className="gf" key={n}>
      <div className="gf-card gf-head">
        <h1>ZOInvest - Finance Help Section</h1>
        <p>Questions about salary, reimbursements, tax declarations or payments? Send them here and the Finance helpdesk will get back to you.</p>
        <div className="gf-who"><b>{name}</b>{email ? ` · ${email}` : ""}<span>Your name and email are recorded with this query so Finance can reply.</span></div>
      </div>

      <div className="gf-card">
        <label className="gf-q" htmlFor="fq-code">Employee ID</label>
        <input id="fq-code" name="employeeCode" defaultValue={val.employeeCode ?? code} maxLength={40} className="gf-line" />
        <Err m={f.employeeCode} />
      </div>

      <div className="gf-card">
        <label className="gf-q" htmlFor="fq-q">Please share your query <Req /></label>
        <textarea id="fq-q" name="query" required minLength={5} maxLength={4000} rows={5} placeholder="Your answer" defaultValue={val.query} className="gf-text" />
        <Err m={f.query} />
      </div>

      <div className="gf-card">
        <label className="gf-q" htmlFor="fq-file">Please attach the relevant screenshot, if any</label>
        <div className="gf-hint">Upload 1 file: image, PDF, Word or Excel. Max 4 MB.</div>
        <input id="fq-file" type="file" name="file" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" className="gf-file" />
        <Err m={f.file} />
      </div>

      {state?.error ? <div className="gf-err" style={{ margin: "0 0 12px" }}>{state.error}</div> : null}
      <div className="gf-foot"><button className="btn pri" disabled={pending}>{pending ? "Submitting…" : "Submit"}</button><button type="reset" className="gf-clear">Clear form</button></div>
    </form>
  );
}
