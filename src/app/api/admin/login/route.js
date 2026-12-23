import { getStudioConfig } from "@/src/lib/blog-studio/config";
import { jsonError, readJsonBody, StudioError } from "@/src/lib/blog-studio/http";
import {
  getAuthConfig,
  verifyCredentials,
  createSessionToken,
  sessionCookieOptions,
  serializeCookie,
  SESSION_COOKIE,
  clientKey,
  loginRetryAfter,
  recordLoginFailure,
  clearLoginFailures,
  safeNextPath,
} from "@/src/lib/blog-studio/auth";

export const dynamic = "force-dynamic";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** POST /api/admin/login { username, password, next } -> sets the signed session cookie. */
export async function POST(request) {
  try {
    if (!getStudioConfig().enabled) throw new StudioError("Not found", 404);
    if (request.headers.get("x-blog-studio") !== "1") throw new StudioError("Missing studio request header.", 403);

    const auth = getAuthConfig();
    if (!auth.configured) {
      throw new StudioError(`Admin login is not set up: ${auth.problems.join(" ")}`, 503);
    }

    const key = clientKey(request);
    const wait = loginRetryAfter(key);
    if (wait > 0) {
      return Response.json(
        { error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).` },
        { status: 429, headers: { "Retry-After": String(wait) } }
      );
    }

    const body = await readJsonBody(request, 4096);
    const username = typeof body.username === "string" ? body.username.slice(0, 100) : "";
    const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";

    if (!verifyCredentials(username, password, auth)) {
      recordLoginFailure(key);
      await delay(400); // slow down guessing
      throw new StudioError("Incorrect username or password.", 401);
    }

    clearLoginFailures(key);
    const token = createSessionToken(auth);
    return Response.json(
      { ok: true, next: safeNextPath(body.next) },
      { headers: { "Set-Cookie": serializeCookie(SESSION_COOKIE, token, sessionCookieOptions()), "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return jsonError(error);
  }
}
