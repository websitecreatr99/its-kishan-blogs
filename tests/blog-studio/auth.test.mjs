import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  hashPassword,
  verifyPassword,
  verifyCredentials,
  getAuthConfig,
  createSessionToken,
  verifySessionToken,
  readCookie,
  serializeCookie,
  sessionCookieOptions,
  loginRetryAfter,
  recordLoginFailure,
  clearLoginFailures,
  safeNextPath,
  SESSION_COOKIE,
} from "../../src/lib/blog-studio/auth.js";
import { assertStudioAccess, StudioError } from "../../src/lib/blog-studio/http.js";

const PASSWORD = "Correct-Horse-Battery-9";
const HASH = hashPassword(PASSWORD);
const SECRET = "x".repeat(48);
let savedEnv;

beforeEach(() => {
  savedEnv = { ...process.env };
  process.env.ADMIN_USERNAME = "kishan";
  process.env.ADMIN_PASSWORD_HASH = HASH;
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.BLOG_STUDIO_ENABLED = "true";
});
afterEach(() => {
  process.env = savedEnv;
});

test("password hashing: verifies the right password only, no '$' in the hash", () => {
  assert.match(HASH, /^scrypt:16384:8:1:[\w-]+:[\w-]+$/);
  assert.ok(!HASH.includes("$"), "safe inside .env files");
  assert.notEqual(hashPassword(PASSWORD), HASH, "random salt");
  assert.equal(verifyPassword(PASSWORD, HASH), true);
  assert.equal(verifyPassword("wrong-password", HASH), false);
  assert.equal(verifyPassword("", HASH), false);
  assert.equal(verifyPassword(PASSWORD, "garbage"), false);
  assert.throws(() => hashPassword("short"), /at least 10/);
});

test("credentials: username is case-insensitive, password exact", () => {
  assert.equal(verifyCredentials("kishan", PASSWORD), true);
  assert.equal(verifyCredentials("Kishan", PASSWORD), true);
  assert.equal(verifyCredentials("someone", PASSWORD), false);
  assert.equal(verifyCredentials("kishan", PASSWORD.toLowerCase()), false);
});

test("config reports what is missing", () => {
  delete process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_SESSION_SECRET = "short";
  const c = getAuthConfig();
  assert.equal(c.configured, false);
  assert.equal(c.problems.length, 2);
  assert.equal(verifyCredentials("kishan", PASSWORD, c), false, "never logs in when unconfigured");
});

test("sessions: valid token accepted; tampered, expired, wrong secret or changed password rejected", () => {
  const token = createSessionToken();
  assert.equal(verifySessionToken(token)?.user, "kishan");

  const [payload, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "kishan", exp: 9999999999, v: "x" })).toString("base64url");
  assert.equal(verifySessionToken(`${forged}.${sig}`), null, "payload swap");
  assert.equal(verifySessionToken(`${payload}.${sig.slice(0, -2)}AA`), null, "bad signature");
  assert.equal(verifySessionToken(`${token}.extra`), null);
  assert.equal(verifySessionToken(undefined), null);

  assert.equal(verifySessionToken(token, getAuthConfig(), Date.now() + 13 * 3600 * 1000), null, "expires after 12h");

  process.env.ADMIN_SESSION_SECRET = "y".repeat(48);
  assert.equal(verifySessionToken(token), null, "secret rotation logs everyone out");

  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.ADMIN_PASSWORD_HASH = hashPassword("Another-Password-1");
  assert.equal(verifySessionToken(token), null, "password change logs everyone out");
});

test("cookie helpers", () => {
  const header = serializeCookie(SESSION_COOKIE, "abc.def", sessionCookieOptions());
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
  assert.match(header, /Max-Age=43200/);
  assert.equal(readCookie(`theme=dark; ${SESSION_COOKIE}=abc.def; x=1`, SESSION_COOKIE), "abc.def");
  assert.equal(readCookie("theme=dark", SESSION_COOKIE), null);
  assert.match(serializeCookie(SESSION_COOKIE, "", sessionCookieOptions(0)), /Max-Age=0/);
});

test("login rate limit: 5 failures lock the client for 15 minutes", () => {
  const key = "203.0.113.9";
  const t0 = Date.now();
  for (let i = 0; i < 4; i++) recordLoginFailure(key, t0);
  assert.equal(loginRetryAfter(key, t0), 0);
  recordLoginFailure(key, t0);
  assert.ok(loginRetryAfter(key, t0) > 800);
  assert.equal(loginRetryAfter("198.51.100.1", t0), 0, "other clients unaffected");
  assert.equal(loginRetryAfter(key, t0 + 16 * 60 * 1000), 0, "lock expires");
  recordLoginFailure(key, t0);
  clearLoginFailures(key);
  assert.equal(loginRetryAfter(key, t0), 0);
});

test("redirect after login only goes to local pages", () => {
  assert.equal(safeNextPath("/studio"), "/studio");
  assert.equal(safeNextPath("https://evil.com"), "/studio");
  assert.equal(safeNextPath("//evil.com"), "/studio");
  assert.equal(safeNextPath("/\\evil.com"), "/studio");
  assert.equal(safeNextPath("/api/studio/drafts"), "/studio");
  assert.equal(safeNextPath(undefined), "/studio");
});

const req = (headers) => ({ headers: new Headers(headers) });

test("API gate: disabled studio, CSRF header, login required, valid session allowed", () => {
  const cookie = `${SESSION_COOKIE}=${createSessionToken()}`;

  process.env.BLOG_STUDIO_ENABLED = "false";
  assert.throws(() => assertStudioAccess(req({ "x-blog-studio": "1", cookie })), (e) => e instanceof StudioError && e.status === 404);
  process.env.BLOG_STUDIO_ENABLED = "true";

  assert.throws(() => assertStudioAccess(req({ cookie })), (e) => e.status === 403, "CSRF header required");
  assert.throws(() => assertStudioAccess(req({ "x-blog-studio": "1" })), (e) => e.status === 401 && e.details.needsLogin);
  assert.throws(() => assertStudioAccess(req({ "x-blog-studio": "1", cookie: `${SESSION_COOKIE}=forged.token` })), (e) => e.status === 401);
  // localhost alone is no longer enough
  assert.throws(() => assertStudioAccess(req({ "x-blog-studio": "1", host: "localhost:3000" })), (e) => e.status === 401);

  const ok = assertStudioAccess(req({ "x-blog-studio": "1", cookie }));
  assert.equal(ok.session.user, "kishan");

  delete process.env.ADMIN_PASSWORD_HASH;
  assert.throws(() => assertStudioAccess(req({ "x-blog-studio": "1", cookie })), (e) => e.status === 503 && /not set up/.test(e.message));
});

test("logout revocation: tokens issued before validAfter are rejected, new ones accepted", () => {
  const t0 = Date.now();
  const old = createSessionToken(getAuthConfig(), t0);
  assert.ok(verifySessionToken(old, getAuthConfig(), t0 + 1000, 0));
  assert.equal(verifySessionToken(old, getAuthConfig(), t0 + 1000, t0 + 500), null, "revoked by logout");
  const fresh = createSessionToken(getAuthConfig(), t0 + 600);
  assert.ok(verifySessionToken(fresh, getAuthConfig(), t0 + 1000, t0 + 500), "login after logout works");
});
