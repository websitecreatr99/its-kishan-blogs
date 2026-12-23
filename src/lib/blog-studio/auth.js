import crypto from "crypto";

/**
 * Admin authentication for Blog Studio.
 *
 *  - The password is never stored: .env.local holds an scrypt hash
 *    (ADMIN_PASSWORD_HASH), created with `npm run studio:hash-password`.
 *  - A successful login sets a signed, httpOnly, SameSite=Strict cookie.
 *    The signature uses ADMIN_SESSION_SECRET; the token also embeds a
 *    fingerprint of the password hash, so changing the password logs out
 *    every existing session.
 *  - Failed logins are rate-limited per client.
 *
 * Plain Node crypto only, so it works in route handlers, server components
 * and unit tests alike.
 */

export const SESSION_COOKIE = "blog_studio_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

// ---------------- configuration ----------------

export function getAuthConfig() {
  const env = process.env;
  const username = (env.ADMIN_USERNAME || "admin").trim();
  const passwordHash = (env.ADMIN_PASSWORD_HASH || "").trim();
  const secret = (env.ADMIN_SESSION_SECRET || "").trim();
  const problems = [];
  if (!passwordHash) problems.push("ADMIN_PASSWORD_HASH is not set.");
  else if (!parseHash(passwordHash)) problems.push("ADMIN_PASSWORD_HASH is not a valid hash. Generate it with `npm run studio:hash-password`.");
  if (secret.length < 32) problems.push("ADMIN_SESSION_SECRET must be at least 32 characters.");
  return { username, passwordHash, secret, configured: problems.length === 0, problems };
}

// ---------------- password hashing ----------------

/**
 * Hash a password: "scrypt:N:r:p:<salt b64url>:<hash b64url>".
 * ":" (not "$") is used on purpose: Next.js expands "$NAME" inside .env values.
 */
export function hashPassword(password) {
  if (typeof password !== "string" || password.length < 10) {
    throw new Error("Password must be at least 10 characters.");
  }
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), hash.toString("base64url")].join(":");
}

function parseHash(stored) {
  const parts = String(stored).split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [, N, r, p, salt, hash] = parts;
  const nums = [N, r, p].map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n <= 0) || !salt || !hash) return null;
  return { N: nums[0], r: nums[1], p: nums[2], salt: Buffer.from(salt, "base64url"), hash: Buffer.from(hash, "base64url") };
}

export function verifyPassword(password, stored) {
  const parsed = parseHash(stored);
  if (!parsed || typeof password !== "string" || !password) return false;
  try {
    const candidate = crypto.scryptSync(password, parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 64 * 1024 * 1024,
    });
    return crypto.timingSafeEqual(candidate, parsed.hash);
  } catch {
    return false;
  }
}

function safeEqualStrings(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function verifyCredentials(username, password, config = getAuthConfig()) {
  if (!config.configured) return false;
  // Always run scrypt so a wrong username takes as long as a wrong password.
  const passwordOk = verifyPassword(String(password || ""), config.passwordHash);
  const userOk = safeEqualStrings(String(username || "").trim().toLowerCase(), config.username.toLowerCase());
  return passwordOk && userOk;
}

// ---------------- sessions ----------------

const fingerprint = (config) => crypto.createHash("sha256").update(config.passwordHash).digest("base64url").slice(0, 12);
const sign = (payload, secret) => crypto.createHmac("sha256", secret).update(payload).digest("base64url");

export function createSessionToken(config = getAuthConfig(), now = Date.now()) {
  if (!config.configured) throw new Error("Admin login is not configured.");
  const payload = Buffer.from(
    JSON.stringify({ u: config.username, iat: now, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS, v: fingerprint(config) })
  ).toString("base64url");
  return `${payload}.${sign(payload, config.secret)}`;
}

/**
 * Returns { user } for a valid, unexpired token, otherwise null.
 * Tokens issued before `validAfter` (ms, set by logout) are rejected.
 */
export function verifySessionToken(token, config = getAuthConfig(), now = Date.now(), validAfter = 0) {
  if (!config.configured || typeof token !== "string") return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = sign(payload, config.secret);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.u !== config.username || data.v !== fingerprint(config)) return null;
    if (!Number.isFinite(data.exp) || data.exp * 1000 <= now) return null;
    if (!Number.isFinite(data.iat) || data.iat < validAfter) return null;
    return { user: data.u, expiresAt: new Date(data.exp * 1000).toISOString() };
  } catch {
    return null;
  }
}

export function sessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

/** Serialise a Set-Cookie header value (for Route Handler responses). */
export function serializeCookie(name, value, opts) {
  const parts = [`${name}=${value}`, `Path=${opts.path || "/"}`, `Max-Age=${opts.maxAge}`, `SameSite=${opts.sameSite === "strict" ? "Strict" : "Lax"}`];
  if (opts.httpOnly) parts.push("HttpOnly");
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(cookieHeader, name) {
  for (const part of String(cookieHeader || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

// ---------------- login rate limiting ----------------

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map(); // key -> { count, first }

export function clientKey(request) {
  const fwd = request.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : request.headers.get("x-real-ip") || "local").trim() || "local";
}

/** Returns seconds to wait if the client is locked out, otherwise 0. */
export function loginRetryAfter(key, now = Date.now()) {
  const entry = failures.get(key);
  if (!entry) return 0;
  if (now - entry.first > WINDOW_MS) {
    failures.delete(key);
    return 0;
  }
  return entry.count >= MAX_FAILURES ? Math.ceil((entry.first + WINDOW_MS - now) / 1000) : 0;
}

export function recordLoginFailure(key, now = Date.now()) {
  const entry = failures.get(key);
  if (!entry || now - entry.first > WINDOW_MS) failures.set(key, { count: 1, first: now });
  else entry.count += 1;
  if (failures.size > 5000) failures.delete(failures.keys().next().value);
}

export function clearLoginFailures(key) {
  failures.delete(key);
}

/** Only allow redirects to local paths ("/studio"), never to other sites. */
export function safeNextPath(next) {
  const n = String(next || "");
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !/^\/api\//.test(n) ? n.slice(0, 200) : "/studio";
}
