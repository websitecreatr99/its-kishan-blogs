import { studioRoute } from "@/src/lib/blog-studio/route";
import { readHistory } from "@/src/lib/blog-studio/store";

export const dynamic = "force-dynamic";

/** GET /api/studio/history - generation / draft / publish events, newest first. */
export const GET = studioRoute(async () => Response.json({ history: (await readHistory()).slice(0, 200) }));
