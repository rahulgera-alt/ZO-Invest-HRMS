import { requireViewer } from "@/lib/auth/current";
import { previewViewer } from "@/lib/target";
import { getOnboardingSettings, onboardingTasksFor } from "@/lib/onboarding";
import { OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { OnbTaskStatus } from "@/components/onboarding/onb-ui";

export const metadata = { title: "My onboarding" };

/** The new joiner's welcome page and their own onboarding tasks. */
export default async function MyOnboarding() {
  const me = await requireViewer();
  const pv = await previewViewer(me);
  const v = pv ?? me;
  const [s, all] = await Promise.all([getOnboardingSettings(), onboardingTasksFor([v.id])]);
  const mine = all.filter((x) => x.task.owner === "employee");
  const others = all.filter((x) => x.task.owner !== "employee");
  const today = todayIST();
  return (
    <>
      <div className="welcome" style={{ marginBottom: 16 }}><div><h2>Welcome, {v.name.split(" ")[0]}!</h2><p>{s.welcome}</p></div></div>
      <div className="cols g2">
        <section className="card">
          <div className="card-h"><h3>My tasks</h3><span className="count">{mine.filter((x) => x.task.status === "done").length}/{mine.length}</span></div>
          {mine.map(({ task }) => (
            <div key={task.id} className="ap">
              <div className={`avatar ${task.status === "done" ? "ok" : ""}`}>{task.status === "done" ? "✓" : "•"}</div>
              <div><div className="who">{task.title}</div><div className="det"><span className={task.status !== "done" && task.dueDate < today ? "neg" : ""}>Due {fD(task.dueDate)}</span><span>{TASK_STATUS[task.status]}</span>{task.fileId ? <a href={`/api/files/${task.fileId}`} target="_blank" rel="noopener noreferrer">Your file</a> : null}</div>
                {task.description ? <div className="muted small" style={{ marginTop: 4 }}>{task.description}</div> : null}</div>
              {pv ? <span /> : <OnbTaskStatus id={task.id} status={task.status} kind={task.kind} hasFile={!!task.fileId} />}
            </div>
          ))}
          {!mine.length ? <div className="empty small">Nothing for you to do.</div> : null}
        </section>
        <section className="card">
          <div className="card-h"><h3>Your manager and HR are working on</h3></div>
          {others.map(({ task, assignee }) => (
            <div key={task.id} className="ap"><div className={`avatar ${task.status === "done" ? "ok" : ""}`}>{task.status === "done" ? "✓" : "•"}</div>
              <div><div className="who">{task.title}</div><div className="det"><span>{OWNER[task.owner]}{assignee ? ` · ${assignee}` : ""}</span><span>{TASK_STATUS[task.status]}</span></div></div><span /></div>
          ))}
          {!others.length ? <div className="empty small">No onboarding checklist.</div> : null}
        </section>
      </div>
    </>
  );
}
