import Link from "next/link";
import InboxPage from "../../inbox/page";

export const metadata = { title: "Time Attend · Approvals" };

// The Inbox, limited to leave and attendance requests.
export default function TimeApprovals(props: { searchParams: Promise<{ id?: string; tab?: string; g?: string; q?: string; sort?: string }> }) {
  return (
    <>
      <div className="lp-all"><Link className="btn out sm" href="/time/leave-requests">All leave requests</Link></div>
      <InboxPage {...props} only="time" base="/time/approvals" />
    </>
  );
}
