import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, str, StudioError } from "@/src/lib/blog-studio/http";
import { fetchReferences, MAX_REFERENCES } from "@/src/lib/blog-studio/research";
import { briefFromReferences } from "@/src/lib/blog-studio/generator";

export const dynamic = "force-dynamic";

/**
 * POST /api/studio/references { urls: string[] | "one per line", model?, deriveBrief? }
 * Fetches the author's reference pages (public http/https only) and, when
 * deriveBrief is true, asks the model for a topic/keywords/audience brief.
 */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request);
  const urls = (Array.isArray(body.urls) ? body.urls : String(body.urls || "").split(/[\s,]+/))
    .map((u) => String(u).trim())
    .filter(Boolean);
  if (urls.length > MAX_REFERENCES) throw new StudioError(`Use at most ${MAX_REFERENCES} reference links.`);

  const { sources, errors } = await fetchReferences(urls);
  if (!sources.length) {
    throw new StudioError(`None of the links could be read:\n${errors.map((e) => `${e.url}: ${e.error}`).join("\n")}`, 422);
  }
  const brief = body.deriveBrief
    ? await briefFromReferences(sources, { model: str(body.model, { field: "Model", max: 120 }) || undefined, signal: request.signal })
    : null;
  return Response.json({ sources, errors, brief });
});
