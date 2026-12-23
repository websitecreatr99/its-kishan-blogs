import { cookies } from "next/headers";
import { getAuthConfig, verifySessionToken, SESSION_COOKIE } from "./auth";
import { getSessionsValidAfter } from "./session-store";

/** Read and verify the admin session in a Server Component. Returns { user } or null. */
export async function getAdminSession() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value, getAuthConfig(), Date.now(), getSessionsValidAfter());
}
