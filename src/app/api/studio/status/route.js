import { studioRoute } from "@/src/lib/blog-studio/route";
import { getLlmStatus } from "@/src/lib/blog-studio/llm";
import { imageProviderStatus } from "@/src/lib/blog-studio/images";

export const dynamic = "force-dynamic";

/** GET /api/studio/status - LLM availability, installed models and configured integrations. */
export const GET = studioRoute(async (_request, _ctx, config) => {
  const llm = await getLlmStatus();
  return Response.json({
    llm,
    images: imageProviderStatus(),
    research: { wikipedia: config.research.enabled },
    author: config.author,
  });
});
