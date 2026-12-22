import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, str } from "@/src/lib/blog-studio/http";
import { parseBrief, generateSeo } from "@/src/lib/blog-studio/generator";

export const dynamic = "force-dynamic";

/** POST /api/studio/seo { ...brief, title, content } - regenerate SEO metadata for edited content. */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request, 1024 * 1024);
  const brief = parseBrief(body);
  const title = str(body.title, { field: "Title", required: true, max: 150 });
  const content = str(body.content, { field: "Content", required: true, max: 200000 });
  const seo = await generateSeo(brief, title, content, { signal: request.signal });
  return Response.json({ seo });
});
