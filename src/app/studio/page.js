import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getStudioConfig } from "@/src/lib/blog-studio/config";
import { getAdminSession } from "@/src/lib/blog-studio/session-server";
import BlogStudio from "@/src/components/Studio/BlogStudio";

export const metadata = {
  title: "Blog Studio",
  robots: { index: false, follow: false },
};

/**
 * AI Blog Studio dashboard - admin only. Enabled automatically in `next dev`;
 * returns 404 in production unless BLOG_STUDIO_ENABLED=true (see README).
 */
export default async function StudioPage() {
  // Evaluate the env flag and session per request, never at build time.
  await connection();
  if (!getStudioConfig().enabled) notFound();
  const session = await getAdminSession();
  if (!session) redirect("/admin/login?next=/studio");
  return <BlogStudio user={session.user} />;
}
