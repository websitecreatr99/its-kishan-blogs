import { getStudioConfig } from "./config";
import { getAuthConfig, verifySessionToken, readCookie, SESSION_COOKIE } from "./auth";
import { getSessionsValidAfter } from "./session-store";

/** Error carrying an HTTP status and a message that is safe to show in the UI. */
export class StudioError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function jsonError(error) {
  const status = error instanceof StudioError ? error.status : 500;
  const message =
    error instanceof StudioError
      ? error.message
      : "Unexpected server error. Check the terminal running Next.js for details.";
  if (!(error instanceof StudioError)) {
    console.error("[blog-studio]", error);
  }
  return Response.json(
    { error: message, ...(error?.details ? { details: error.details } : {}) },
    { status }
  );
}

/**
 * Access gate for every studio API route.
 * - Studio must be enabled (on by default in `next dev`, off in production).
 * - Requests must carry the custom `x-blog-studio` header. Browsers cannot send
 *   custom headers cross-origin without a CORS preflight (which we never approve),
 *   so this blocks CSRF from other websites (on top of the SameSite=Strict cookie).
 * - The admin must be logged in: a valid signed session cookie is required.
 */
export function assertStudioAccess(request) {
  const config = getStudioConfig();
  if (!config.enabled) {
    throw new StudioError("Not found", 404);
  }
  if (request.headers.get("x-blog-studio") !== "1") {
    throw new StudioError("Missing studio request header.", 403);
  }
  const auth = getAuthConfig();
  if (!auth.configured) {
    throw new StudioError(`Admin login is not set up: ${auth.problems.join(" ")} See README "Admin login".`, 503, { needsLogin: true });
  }
  const session = verifySessionToken(readCookie(request.headers.get("cookie"), SESSION_COOKIE), auth, Date.now(), getSessionsValidAfter());
  if (!session) {
    throw new StudioError("Your session has expired or you are not logged in. Please log in again.", 401, { needsLogin: true });
  }
  return { ...config, session };
}

export async function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) throw new StudioError("Request body is too large.", 413);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new StudioError("Request body must be valid JSON.");
  }
}

// ---------- tiny validation helpers ----------

export function str(value, { field, required = false, max = 10000, min = 0 } = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new StudioError(`${field} must be text.`);
  const v = value.trim();
  if (required && !v) throw new StudioError(`${field} is required.`);
  if (v && v.length < min) throw new StudioError(`${field} must be at least ${min} characters.`);
  if (v.length > max) throw new StudioError(`${field} must be at most ${max} characters.`);
  return v;
}

export function oneOf(value, allowed, { field, fallback } = {}) {
  if ((value === undefined || value === null || value === "") && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) {
    throw new StudioError(`${field} must be one of: ${allowed.join(", ")}.`);
  }
  return value;
}

export function strList(value, { field, maxItems = 30, maxLen = 120 } = {}) {
  if (value === undefined || value === null || value === "") return [];
  const arr = Array.isArray(value) ? value : String(value).split(",");
  return arr
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean)
    .slice(0, maxItems)
    .map((v) => {
      if (v.length > maxLen) throw new StudioError(`${field} items must be at most ${maxLen} characters.`);
      return v;
    });
}
