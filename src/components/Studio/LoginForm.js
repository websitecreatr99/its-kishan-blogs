"use client";

import { useState } from "react";
import { Button, Card, Field, Notice, inputClass } from "./ui";

export default function LoginForm({ next, configured, problems }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-blog-studio": "1" },
        body: JSON.stringify({ username, password, next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Login failed (HTTP ${res.status}).`);
      // Full navigation so the server sees the new cookie.
      window.location.assign(data.next || "/studio");
    } catch (err) {
      setError(err.message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-sm items-center px-5 py-12">
      <Card title="Admin login" subtitle="Sign in to Blog Studio." className="w-full">
        {!configured ? (
          <Notice kind="warn">
            {`Admin login is not set up yet.\n${problems.join("\n")}\n\nRun "npm run studio:hash-password" and add the lines it prints to .env.local, then restart the dev server.`}
          </Notice>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Username">
              <input
                className={inputClass}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
                required
                maxLength={100}
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                className={inputClass}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                maxLength={200}
              />
            </Field>
            <Notice kind="error">{error}</Notice>
            <Button type="submit" variant="primary" busy={busy} className="w-full" disabled={!username || !password}>
              Sign in
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
