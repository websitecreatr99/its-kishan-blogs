import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody } from "@/src/lib/blog-studio/http";
import { parseBrief, generateArticle, assertOutline } from "@/src/lib/blog-studio/generator";
import { addHistory } from "@/src/lib/blog-studio/store";
import { articleStats } from "@/src/lib/blog-studio/seo";

export const dynamic = "force-dynamic";

/**
 * POST /api/studio/generate { ...brief, outline }
 * Streams newline-delimited JSON events so the dashboard can show progress:
 *   {type:"progress"|"partial"|"warning"|"done"|"error", ...}
 */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request);
  const brief = parseBrief(body);
  const outline = assertOutline(body.outline);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          // client disconnected
        }
      };
      try {
        const result = await generateArticle(brief, outline, send, { signal: request.signal });
        const words = articleStats(result.content).words;
        await addHistory({
          type: "generated",
          topic: brief.topic,
          title: outline.title,
          model: brief.model || null,
          durationMs: result.durationMs,
          words,
        });
        send({ type: "done", ...result, title: outline.title });
      } catch (err) {
        const message = err?.status ? err.message : "Generation failed unexpectedly. Check the server logs.";
        if (!err?.status) console.error("[blog-studio] generate", err);
        await addHistory({ type: "error", topic: brief.topic, note: `Generation failed: ${message}`, model: brief.model || null });
        send({ type: "error", error: message });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
});
