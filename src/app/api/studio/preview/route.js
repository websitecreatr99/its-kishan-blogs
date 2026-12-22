import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody } from "@/src/lib/blog-studio/http";
import { renderPreviewHtml, validateMdx } from "@/src/lib/blog-studio/mdx";

export const dynamic = "force-dynamic";

/** POST /api/studio/preview { content } - safe HTML preview + real MDX compile check. */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request, 1024 * 1024);
  const content = typeof body.content === "string" ? body.content : "";
  const [html, mdx] = await Promise.all([renderPreviewHtml(content), validateMdx(content)]);
  return Response.json({ html, mdx });
});
