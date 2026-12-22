import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, str } from "@/src/lib/blog-studio/http";
import { researchTopic } from "@/src/lib/blog-studio/research";

export const dynamic = "force-dynamic";

/** POST /api/studio/research { topic } - real sources from Wikipedia (no AI involved). */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request);
  const topic = str(body.topic, { field: "Topic", required: true, min: 3, max: 200 });
  const result = await researchTopic(topic, { signal: request.signal });
  return Response.json(result);
});
