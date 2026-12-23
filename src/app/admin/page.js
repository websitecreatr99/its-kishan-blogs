import { redirect } from "next/navigation";

/** /admin -> the studio (which sends you to the login page if needed). */
export default function AdminPage() {
  redirect("/studio");
}
