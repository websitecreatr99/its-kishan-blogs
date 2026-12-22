import { studioRoute } from "@/src/lib/blog-studio/route";
import { getDraft, deleteDraft, addHistory } from "@/src/lib/blog-studio/store";

export const dynamic = "force-dynamic";

/** GET /api/studio/drafts/:id */
export const GET = studioRoute(async (_request, ctx) => {
  const { id } = await ctx.params;
  return Response.json({ draft: await getDraft(id) });
});

/** DELETE /api/studio/drafts/:id - deletes the draft only, never a published post. */
export const DELETE = studioRoute(async (_request, ctx) => {
  const { id } = await ctx.params;
  const draft = await getDraft(id);
  await deleteDraft(id);
  await addHistory({ type: "draft_deleted", draftId: id, topic: draft.topic, title: draft.seo?.title || "" });
  return Response.json({ ok: true });
});
