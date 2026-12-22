"use client";

import { Card, Button, Badge } from "./ui";

const fmt = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

const statusTone = { draft: "neutral", published: "green", scheduled: "accent" };

const EVENT_LABEL = {
  outline: ["Outline generated", "neutral"],
  generated: ["Article generated", "accent"],
  draft_created: ["Draft created", "neutral"],
  draft_deleted: ["Draft deleted", "amber"],
  published: ["Published", "green"],
  scheduled: ["Scheduled", "accent"],
  error: ["Error", "red"],
};

export default function LibraryPanel({ drafts, history, currentId, onOpen, onDelete, onRefresh, loading }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Drafts" subtitle="Stored locally in .blog-studio/drafts (not public)." actions={<Button onClick={onRefresh} busy={loading}>Refresh</Button>}>
        {drafts.length === 0 ? (
          <p className="text-sm text-gray">No drafts yet.</p>
        ) : (
          <ul className="divide-y divide-dark/10 dark:divide-light/10">
            {drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-dark dark:text-light">{d.title || d.topic}</p>
                  <p className="text-xs text-gray">
                    <Badge tone={statusTone[d.status] || "neutral"}>{d.status}</Badge> · {d.words} words · updated {fmt(d.updatedAt)}
                    {d.scheduledFor ? ` · goes live ${fmt(d.scheduledFor)}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  {d.publishedSlug && (
                    <a href={`/blogs/${d.publishedSlug}`} target="_blank" rel="noreferrer" className="rounded-lg px-3 py-2 text-sm text-accent underline dark:text-accentDark">
                      View
                    </a>
                  )}
                  <Button onClick={() => onOpen(d.id)} disabled={d.id === currentId}>
                    {d.id === currentId ? "Open" : "Edit"}
                  </Button>
                  <Button variant="danger" onClick={() => onDelete(d)}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Generation history" subtitle="Every outline, generation, draft and publish event.">
        {history.length === 0 ? (
          <p className="text-sm text-gray">Nothing yet.</p>
        ) : (
          <ul className="max-h-[520px] divide-y divide-dark/10 overflow-y-auto dark:divide-light/10">
            {history.map((h) => {
              const [label, tone] = EVENT_LABEL[h.type] || [h.type, "neutral"];
              return (
                <li key={h.id} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={tone}>{label}</Badge>
                    <span className="text-xs text-gray">{fmt(h.at)}</span>
                    {h.model && <span className="text-xs text-gray">· {h.model}</span>}
                    {h.durationMs ? <span className="text-xs text-gray">· {Math.round(h.durationMs / 1000)}s</span> : null}
                    {h.words ? <span className="text-xs text-gray">· {h.words} words</span> : null}
                  </div>
                  <p className="mt-0.5 truncate text-dark dark:text-light">{h.title || h.topic}</p>
                  {h.note && <p className="break-words text-xs text-gray">{h.note}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
