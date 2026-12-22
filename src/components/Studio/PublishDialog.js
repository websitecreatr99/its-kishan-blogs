"use client";

import { useState } from "react";
import { Button, Notice } from "./ui";

/**
 * Explicit approval step. Nothing is ever published without the user ticking
 * the review box and pressing the confirm button here.
 */
export default function PublishDialog({ draft, analysis, onConfirm, onClose, busy, result, error }) {
  const [reviewed, setReviewed] = useState(false);
  const [mode, setMode] = useState("now");
  const [when, setWhen] = useState("");
  const [localError, setLocalError] = useState("");
  const failing = analysis.checks.filter((c) => c.status === "fail");
  const scheduleValid = mode === "now" || Boolean(when);
  const slug = result?.slug || draft.seo.slug;

  function confirm() {
    if (mode === "schedule") {
      const at = new Date(when);
      if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
        setLocalError("Pick a date and time in the future.");
        return;
      }
      setLocalError("");
      onConfirm(at.toISOString());
    } else {
      setLocalError("");
      onConfirm(undefined);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-dark/60 p-4" role="dialog" aria-modal="true" aria-labelledby="publish-title">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-light p-5 text-dark shadow-xl dark:bg-dark dark:text-light dark:border dark:border-light/20">
        {result ? (
          <>
            <h2 id="publish-title" className="text-xl font-semibold">
              {result.scheduled ? "Scheduled" : "Published"} ✓
            </h2>
            <p className="mt-2 text-sm">
              Wrote <code>{result.file}</code>
              {result.scheduled && (
                <>
                  {" "}
                  with publish date <strong>{new Date(result.publishedAt).toLocaleString()}</strong>. It stays hidden until the first build after that time.
                </>
              )}
            </p>
            <p className="mt-3 text-sm">To put it live, commit and push (Vercel deploys automatically):</p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-dark p-3 text-xs text-light">{`git add "content/${slug}" public/blogs/studio
git commit -m "Add blog post: ${slug}"
git push`}</pre>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {!result.scheduled && (
                <a href={result.url} target="_blank" rel="noreferrer" className="rounded-lg border border-dark/25 px-3.5 py-2 text-sm dark:border-light/30">
                  Open locally
                </a>
              )}
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="publish-title" className="text-xl font-semibold">
              Publish “{draft.seo.title || draft.topic}”
            </h2>
            <p className="mt-1 text-sm text-gray">
              Creates <code>content/{slug}/index.mdx</code> with <code>isPublished: true</code>.
            </p>

            {failing.length > 0 && (
              <div className="mt-3">
                <Notice kind="warn">
                  {failing.length} SEO check{failing.length > 1 ? "s" : ""} failing: {failing.map((c) => c.label).join(", ")}. You can still publish.
                </Notice>
              </div>
            )}

            <fieldset className="mt-4 space-y-2 text-sm">
              <legend className="mb-1 font-medium">When</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="when" checked={mode === "now"} onChange={() => setMode("now")} className="text-accent" />
                Publish now
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="when" checked={mode === "schedule"} onChange={() => setMode("schedule")} className="text-accent" />
                Schedule for
                <input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => {
                    setWhen(e.target.value);
                    setMode("schedule");
                  }}
                  className="rounded-lg border-dark/20 bg-light text-sm text-dark dark:border-light/30 dark:bg-dark dark:text-light"
                />
              </label>
              {localError && <p className="text-xs text-red-500">{localError}</p>}
            </fieldset>

            <label className="mt-4 flex items-start gap-2 rounded-lg border border-dark/15 p-3 text-sm dark:border-light/20">
              <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 rounded text-accent" />
              <span>I have reviewed this AI-assisted article, checked facts, code and claims, and approve publishing it.</span>
            </label>

            {error && (
              <div className="mt-3">
                <Notice kind="error">{error}</Notice>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <Button onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="primary"
                busy={busy}
                disabled={!reviewed || !scheduleValid}
                onClick={confirm}
              >
                {mode === "schedule" ? "Schedule post" : "Publish post"}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
