import Link from "next/link";
import { eq } from "drizzle-orm";
import { requireViewer } from "@/lib/auth/current";
import { celebrations } from "@/lib/people";
import { listInbox } from "@/lib/inbox";
import { getDb, t } from "@/db";
import { buildDays } from "@/lib/attendance";
import { leaveView } from "@/lib/leave-view";
import { activeColleagues, loadFeed, quickLinksFor } from "@/lib/feed";
import { hms, n2, t12 } from "@/lib/fmt";
import { I } from "@/components/icons";
import { TimeTile, HolidayTile } from "@/components/home-tiles";
import { QuickLinksTile } from "@/components/home/quick-links";
import { Announcements, Celebrations, Composer, FeedTabs, PostList } from "@/components/home/feed";
import { ApplyLeaveProvider, ApplyLeaveButton } from "@/components/time/apply-leave";
import { WelcomeArt } from "@/components/time/status";

export const metadata = { title: "Home" };

/** Small ring with "N Days" in the middle (Keka "Leave Balances" card). */
function Ring({ avail, total, color }: { avail: number | null; total: number; color: string }) {
  const r = 24, c = 2 * Math.PI * r;
  const p = avail == null ? 1 : total > 0 ? Math.max(0, Math.min(1, avail / total)) : avail > 0 ? 1 : 0;
  return (
    <svg width="60" height="60" viewBox="0 0 60 60" aria-hidden>
      <circle cx="30" cy="30" r={r} fill="none" stroke="var(--line2)" strokeWidth="4" />
      <circle cx="30" cy="30" r={r} fill="none" stroke={color} strokeWidth="4" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 30 30)" strokeLinecap="round" />
      <text x="30" y="28" textAnchor="middle" fontSize="10" fill="currentColor">{avail == null ? "∞" : n2(avail)}</text>
      <text x="30" y="40" textAnchor="middle" fontSize="8.5" fill="currentColor">Days</text>
    </svg>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string; feed?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const scope = sp.feed === "dept" ? "dept" : "org";
  const db = await getDb();
  const [[me], tasks, cel, feed, links, colleagues] = await Promise.all([
    db.select().from(t.employees).where(eq(t.employees.id, v.id)),
    listInbox(v, "pending"),
    celebrations(),
    loadFeed(v, scope),
    quickLinksFor(),
    activeColleagues(),
  ]);
  const lv = await leaveView(v, me);
  const { settings, today } = lv;
  const [todayRow] = await buildDays(v.id, today, today);
  const lastPunch = todayRow ? [...todayRow.punches].sort((a, b) => a[0].localeCompare(b[0])).at(-1) : undefined;
  const next: "IN" | "OUT" = lastPunch?.[1] === "IN" || (todayRow?.firstIn && !todayRow.lastOut) ? "OUT" : "IN";
  const meta = todayRow?.firstIn
    ? [`First in ${t12(todayRow.firstIn)}`, todayRow.lateMin ? `⏱ ${hms(todayRow.lateMin * 60)} late` : "✓ On time"]
    : todayRow?.kind === "leave" ? ["On leave today"]
    : todayRow?.kind === "holiday" ? [`Holiday — ${todayRow.holiday}`]
    : todayRow?.kind === "woff" ? ["Weekly off"]
    : ["No time entries logged yet"];
  const shift = `${t12(settings.shiftStart).replace(":00 ", " ")} – ${t12(settings.shiftEnd).replace(":00 ", " ")}`;
  const COLORS = ["#4fc3c9", "#8f85d6", "#e8a37a", "#6fbf73"];
  const rings = lv.balances.filter((b) => b.type.active).slice(0, 4);
  const mapCel = <T extends { id: number; name: string; days: number }>(xs: T[], date: (x: T) => string | null, years?: (x: T) => number) =>
    xs.map((x) => ({ id: x.id, name: x.name, days: x.days, date: date(x) ?? "", years: years?.(x) }));

  return (
    <ApplyLeaveProvider p={lv.apply}>
      {sp.denied ? <div className="alert bad">You don&apos;t have access to that page.</div> : null}
      <div className="home">
        <div className="welcome"><WelcomeArt /><div><h2>Welcome {v.name}!</h2></div></div>
        <div className="grid-home">
          <div className="qa">
            <div className="qa-title">Quick Access {v.isPeopleAdmin ? <Link href="/admin/content" className="qa-gear" aria-label="Set up quick links and documents" data-tip="Set up quick links"><I.gear /></Link> : null}</div>
            <TimeTile shift={shift} meta={meta} next={next} webClock={settings.webClockIn} />
            <HolidayTile holidays={lv.holidays.map((h) => ({ date: h.date, name: h.name }))} today={today} />
            <QuickLinksTile links={links} manage={v.isPeopleAdmin} />
            <div className="card lbal">
              <h4>Leave Balances</h4>
              <div className="lbal-row">
                {rings.map((b, i) => (
                  <Link key={b.type.id} href="/me/leave" className="lbal-i" data-tip={`${b.type.name}: ${Number.isFinite(b.available) ? `${n2(b.available)} available` : `no limit, ${n2(b.consumed)} taken this year`}`}>
                    <Ring avail={b.type.accrual === "unlimited" ? null : b.available} total={b.type.accrual === "monthly_upfront" ? Math.max(b.accrued, 1) : Number(b.type.quota) || Math.max(b.available ?? 0, 1)} color={COLORS[i % COLORS.length]} />
                    <span>{b.type.name}</span>
                  </Link>
                ))}
                <div className="lbal-acts">{lv.apply ? <ApplyLeaveButton className="linkbtn" /> : null}<Link href="/me/leave">View All Balances</Link></div>
              </div>
            </div>
            <div className="tile t-inbox">
              <div className="t-h"><span>Inbox</span></div>
              <div className="ib"><b>{tasks.length}</b>
                <span>{tasks.length ? "Tasks waiting for your approval. Please click on take action for more details." : "No tasks waiting for your approval. You are all caught up."}</span>
                <Link className="btn-w" href="/inbox">Take Action</Link></div>
            </div>
          </div>

          <div className="home-right feed">
            <FeedTabs scope={scope} deptLabel={feed.deptLabel} />
            <Composer scope={scope} colleagues={colleagues.filter((c) => c.id !== v.id)} me={v.name} />
            <Announcements items={feed.announcements} canAdd={v.isPeopleAdmin} today={today} />
            <Celebrations
              birthdays={mapCel(cel.birthdays, (x) => x.dob)}
              anniversaries={mapCel(cel.anniversaries, (x) => x.doj, (x) => x.years)}
              joiners={mapCel(cel.joiners.map((x) => ({ ...x, days: 0 })), (x) => x.doj)} />
            <PostList posts={feed.posts} empty={scope === "dept" ? "No posts in your department yet. Start the conversation!" : "No posts yet. Share an update, run a poll or praise a colleague."} />
          </div>
        </div>
      </div>
    </ApplyLeaveProvider>
  );
}
