import { studioRoute, parseDraftInput } from "@/src/lib/blog-studio/route";
import { readJsonBody } from "@/src/lib/blog-studio/http";
import { listDrafts, saveDraft, addHistory } from "@/src/lib/blog-studio/store";

export const dynamic = "force-dynamic";

/** GET /api/studio/drafts - list saved drafts. */
export const GET = studioRoute(async () => Response.json({ drafts: await listDrafts() }));

/** POST /api/studio/drafts - create or update a draft. */
export const POST = studioRoute(async (request) => {
  const input = parseDraftInput(await readJsonBody(request, 4 * 1024 * 1024));
  const isNew = !input.id;
  const draft = await saveDraft(input);
  if (isNew) {
    await addHistory({ type: "draft_created", draftId: draft.id, topic: draft.topic, title: draft.seo?.title || "" });
  }
  return Response.json({ draft });
});
