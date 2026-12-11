import InboxPage from "../../inbox/page";

export const metadata = { title: "Time Attend · Approvals" };

// The Inbox, limited to leave and attendance requests.
export default function TimeApprovals(props: { searchParams: Promise<{ id?: string }> }) {
  return <InboxPage {...props} only="time" />;
}
