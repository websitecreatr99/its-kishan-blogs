import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStudioConfig } from "@/src/lib/blog-studio/config";
import BlogStudio from "@/src/components/Studio/BlogStudio";

export const metadata = {
  title: "Blog Studio",
  robots: { index: false, follow: false },
};

/**
 * AI Blog Studio dashboard. Enabled automatically in `next dev`; returns 404
 * in production unless BLOG_STUDIO_ENABLED=true (see README).
 */
export default async function StudioPage() {
  // Evaluate the env flag per request, never at build time.
  await connection();
  if (!getStudioConfig().enabled) notFound();
  return <BlogStudio />;
}
