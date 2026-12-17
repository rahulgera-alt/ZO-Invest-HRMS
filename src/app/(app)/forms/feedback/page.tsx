import { requireViewer } from "@/lib/auth/current";
import { FeedbackForm } from "@/components/forms/hr-forms";

export const metadata = { title: "Feedback Box" };

export default async function FeedbackPage() {
  const v = await requireViewer();
  return <FeedbackForm email={v.email} />;
}
