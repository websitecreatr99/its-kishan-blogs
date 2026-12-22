import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, str, strList } from "@/src/lib/blog-studio/http";
import { suggestInternalLinks } from "@/src/lib/blog-studio/posts";

export const dynamic = "force-dynamic";

/** POST /api/studio/links - internal linking suggestions from existing posts. */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request, 1024 * 1024);
  const suggestions = await suggestInternalLinks({
    title: str(body.title, { field: "Title", max: 150 }),
    focusKeyword: str(body.focusKeyword, { field: "Focus keyword", max: 80 }),
    keywords: strList(body.keywords, { field: "Keywords", maxItems: 15, maxLen: 80 }),
    tags: strList(body.tags, { field: "Tags", maxItems: 6, maxLen: 40 }),
    content: typeof body.content === "string" ? body.content.slice(0, 200000) : "",
    excludeSlug: str(body.slug, { field: "Slug", max: 120 }),
  });
  return Response.json({ suggestions });
});
