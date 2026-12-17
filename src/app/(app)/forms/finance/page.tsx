import { requireViewer } from "@/lib/auth/current";
import { FinanceForm } from "@/components/forms/hr-forms";

export const metadata = { title: "Finance Helpdesk" };

export default async function FinancePage() {
  const v = await requireViewer();
  return <FinanceForm code={v.code} name={v.name} email={v.email} />;
}
