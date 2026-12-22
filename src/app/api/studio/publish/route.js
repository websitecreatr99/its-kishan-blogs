import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, StudioError, str } from "@/src/lib/blog-studio/http";
import { getDraft, saveDraft, addHistory } from "@/src/lib/blog-studio/store";
import { publishDraft } from "@/src/lib/blog-studio/publish";

export const dynamic = "force-dynamic";

/**
 * POST /api/studio/publish { draftId, confirm: true, publishAt? }
 * Publishing only ever happens through this explicit, confirmed request.
 */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request);
  if (body.confirm !== true) {
    throw new StudioError("Publishing requires explicit confirmation.", 400);
  }
  const draft = await getDraft(str(body.draftId, { field: "Draft id", required: true, max: 64 }));
  const publishAt = str(body.publishAt, { field: "Schedule", max: 40 }) || undefined;
  const result = await publishDraft(draft, { publishAt });

  await saveDraft({
    ...draft,
    status: result.scheduled ? "scheduled" : "published",
    publishedSlug: result.slug,
    publishedAt: result.publishedAt,
    scheduledFor: result.scheduled ? result.publishedAt : null,
  });
  await addHistory({
    type: result.scheduled ? "scheduled" : "published",
    draftId: draft.id,
    topic: draft.topic,
    title: draft.seo?.title || "",
    note: result.scheduled ? `Scheduled for ${result.publishedAt}` : result.file,
  });
  return Response.json({ result });
});
