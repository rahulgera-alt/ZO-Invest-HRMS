import { redirect } from "next/navigation";

/** The old single-page form moved to the four-step wizard. */
export default function NewPersonPage() {
  redirect("/org/add-employee");
}
