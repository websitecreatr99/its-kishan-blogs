import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody } from "@/src/lib/blog-studio/http";
import { parseBrief, generateOutline } from "@/src/lib/blog-studio/generator";
import { addHistory } from "@/src/lib/blog-studio/store";

export const dynamic = "force-dynamic";

/** POST /api/studio/outline - brief -> AI outline (JSON). */
export const POST = studioRoute(async (request) => {
  const brief = parseBrief(await readJsonBody(request));
  const started = Date.now();
  try {
    const outline = await generateOutline(brief, { signal: request.signal });
    await addHistory({ type: "outline", topic: brief.topic, title: outline.title, model: brief.model || null, durationMs: Date.now() - started });
    return Response.json({ outline });
  } catch (err) {
    await addHistory({ type: "error", topic: brief.topic, note: `Outline failed: ${err.message}`, model: brief.model || null });
    throw err;
  }
});
