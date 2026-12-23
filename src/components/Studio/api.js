"use client";

/** Browser-side client for /api/studio/*. */

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// The session itself travels in an httpOnly cookie; this header blocks CSRF.
function headers(extra = {}) {
  return { "x-blog-studio": "1", ...extra };
}

/** Send the admin back to the login page when the session is missing or expired. */
function redirectToLogin() {
  // Full page load on purpose: the server re-checks the session cookie.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/admin/login?next=${encodeURIComponent(window.location.pathname)}`);
}

export async function logout() {
  await fetch("/api/admin/logout", { method: "POST", headers: headers() }).catch(() => {});
  // Full page load on purpose: drops all in-memory article state after logout.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/admin/login");
}

async function handle(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401 && data?.details?.needsLogin) redirectToLogin();
  if (!res.ok) {
    const problems = data?.details?.problems;
    const msg = (data?.error || `Request failed (HTTP ${res.status})`) + (problems ? `\n• ${problems.join("\n• ")}` : "");
    throw new ApiError(msg, res.status, data);
  }
  return data;
}

export async function apiGet(path, { signal } = {}) {
  return handle(await fetch(`/api/studio${path}`, { headers: headers(), signal, cache: "no-store" }));
}

export async function apiSend(path, body, { method = "POST", signal } = {}) {
  return handle(
    await fetch(`/api/studio${path}`, {
      method,
      headers: headers({ "Content-Type": "application/json" }),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  );
}

export async function apiUpload(path, formData) {
  return handle(await fetch(`/api/studio${path}`, { method: "POST", headers: headers(), body: formData }));
}

/** POST and consume an NDJSON stream, calling onEvent for each event. */
export async function apiStream(path, body, onEvent, { signal } = {}) {
  const res = await fetch(`/api/studio${path}`, {
    method: "POST",
    headers: headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) return handle(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer.trim()));
}
