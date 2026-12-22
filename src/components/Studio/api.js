"use client";

/** Browser-side client for /api/studio/*. */

const PASSWORD_KEY = "blog-studio-password";

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function setStudioPassword(pw) {
  try {
    if (pw) sessionStorage.setItem(PASSWORD_KEY, pw);
    else sessionStorage.removeItem(PASSWORD_KEY);
  } catch {}
}

function headers(extra = {}) {
  let pw = "";
  try {
    pw = sessionStorage.getItem(PASSWORD_KEY) || "";
  } catch {}
  return { "x-blog-studio": "1", ...(pw ? { "x-studio-password": pw } : {}), ...extra };
}

async function handle(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {}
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
