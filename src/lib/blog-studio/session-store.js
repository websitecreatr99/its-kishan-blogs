import fs from "fs";
import path from "path";
import { getStudioConfig } from "./config";

/**
 * Server-side session revocation. Session cookies are stateless signed tokens,
 * so logging out records a timestamp here; any token issued before it is
 * rejected (this signs the admin out on every device). Stored next to drafts
 * in the git-ignored .blog-studio folder.
 */

function file() {
  return path.join(getStudioConfig().paths.data, "auth.json");
}

export function getSessionsValidAfter() {
  try {
    const data = JSON.parse(fs.readFileSync(file(), "utf8"));
    return Number.isFinite(data.sessionsValidAfter) ? data.sessionsValidAfter : 0;
  } catch {
    return 0;
  }
}

export function revokeAllSessions(now = Date.now()) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ sessionsValidAfter: now }, null, 2), "utf8");
}
