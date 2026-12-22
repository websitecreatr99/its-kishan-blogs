"use client";

import { useState } from "react";
import { apiSend } from "./api";
import { Card, Button, Notice, Badge, inputClass, Spinner } from "./ui";
import { cx } from "@/src/utils";

export default function EditorPanel({ draft, update, busy, progress, stats, onCancel }) {
  const [mode, setMode] = useState("edit");
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const generating = busy === "generate" || busy === "quick" || busy === "links";

  if (!draft.content && !generating) return null;

  async function showPreview() {
    setMode("preview");
    setLoadingPreview(true);
    setPreviewError("");
    try {
      setPreview(await apiSend("/preview", { content: draft.content }));
    } catch (e) {
      setPreviewError(e.message);
    } finally {
      setLoadingPreview(false);
    }
  }

  return (
    <Card
      title="3. Article"
      subtitle="Markdown / MDX. The page title is the H1, so sections start at ## (H2)."
      actions={
        <div className="flex rounded-lg border border-dark/20 dark:border-light/30 p-0.5" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "edit"} className={cx("rounded-md px-3 py-1 text-sm", mode === "edit" ? "bg-accent text-light dark:bg-accentDark dark:text-dark" : "text-dark dark:text-light")} onClick={() => setMode("edit")}>
            Edit
          </button>
          <button type="button" role="tab" aria-selected={mode === "preview"} className={cx("rounded-md px-3 py-1 text-sm", mode === "preview" ? "bg-accent text-light dark:bg-accentDark dark:text-dark" : "text-dark dark:text-light")} onClick={showPreview} disabled={!draft.content}>
            Preview
          </button>
        </div>
      }
    >
      {generating && (
        <div className="mb-3 rounded-lg border border-accent/30 dark:border-accentDark/40 p-3">
          <div className="flex items-center justify-between gap-3 text-sm text-dark dark:text-light">
            <span className="flex items-center gap-2">
              <Spinner /> {progress?.label || "Starting…"}
            </span>
            <Button variant="danger" onClick={onCancel}>
              Cancel
            </Button>
          </div>
          {progress?.total ? (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-dark/10 dark:bg-light/10">
              <div className="h-full bg-accent dark:bg-accentDark transition-all" style={{ width: `${Math.round((progress.step / progress.total) * 100)}%` }} />
            </div>
          ) : null}
          <p className="mt-2 text-xs text-gray">Local models can take several minutes for a long article. Keep this tab open.</p>
        </div>
      )}

      {mode === "edit" ? (
        <textarea
          aria-label="Article body"
          className={`${inputClass} min-h-[520px] font-mono text-[13px] leading-relaxed`}
          value={draft.content}
          onChange={(e) => update((d) => ({ ...d, content: e.target.value }))}
          readOnly={generating}
          spellCheck
        />
      ) : (
        <div>
          {loadingPreview && (
            <p className="flex items-center gap-2 text-sm text-gray">
              <Spinner /> Rendering preview…
            </p>
          )}
          <Notice kind="error">{previewError}</Notice>
          {preview && (
            <>
              <div className="mb-3">
                {preview.mdx.ok ? (
                  <Badge tone="green">Valid MDX - will build on the site</Badge>
                ) : (
                  <Notice kind="error">
                    MDX error{preview.mdx.line ? ` on line ${preview.mdx.line}` : ""}: {preview.mdx.error}
                  </Notice>
                )}
              </div>
              {draft.image?.path && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.image.path} alt={draft.image.alt || draft.seo.imageAlt || ""} className="mb-4 max-h-72 w-full rounded-lg object-cover" />
              )}
              <h1 className="mb-4 text-3xl font-semibold text-dark dark:text-light">{draft.seo.title || "Untitled"}</h1>
              <div
                className="prose max-w-none font-in dark:prose-invert prose-li:marker:text-accent dark:prose-li:marker:text-accentDark"
                // HTML comes from our own server-side remark render with raw HTML stripped.
                dangerouslySetInnerHTML={{ __html: preview.html }}
              />
            </>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-3 text-xs text-gray">
        <span>{stats.words} words</span>
        <span>{stats.readingMinutes} min read</span>
        <span>{stats.headings?.filter((h) => h.level === 2).length || 0} sections</span>
        <span>{stats.internalLinks} internal links</span>
      </div>
    </Card>
  );
}
