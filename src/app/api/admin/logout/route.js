import { jsonError, StudioError } from "@/src/lib/blog-studio/http";
import { serializeCookie, sessionCookieOptions, SESSION_COOKIE } from "@/src/lib/blog-studio/auth";
import { revokeAllSessions } from "@/src/lib/blog-studio/session-store";

export const dynamic = "force-dynamic";

/** POST /api/admin/logout -> revokes all sessions server-side and clears the cookie. */
export async function POST(request) {
  try {
    if (request.headers.get("x-blog-studio") !== "1") throw new StudioError("Missing studio request header.", 403);
    revokeAllSessions();
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": serializeCookie(SESSION_COOKIE, "", sessionCookieOptions(0)), "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return jsonError(error);
  }
}
