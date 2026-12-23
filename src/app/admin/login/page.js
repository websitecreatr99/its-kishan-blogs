import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getStudioConfig } from "@/src/lib/blog-studio/config";
import { getAuthConfig, safeNextPath } from "@/src/lib/blog-studio/auth";
import { getAdminSession } from "@/src/lib/blog-studio/session-server";
import LoginForm from "@/src/components/Studio/LoginForm";

export const metadata = {
  title: "Admin login",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage({ searchParams }) {
  await connection();
  if (!getStudioConfig().enabled) notFound();
  const next = safeNextPath((await searchParams)?.next);
  if (await getAdminSession()) redirect(next);
  const auth = getAuthConfig();
  return <LoginForm next={next} configured={auth.configured} problems={auth.problems} />;
}
