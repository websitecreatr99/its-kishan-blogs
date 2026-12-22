"use client";

import { Card, Button, Badge } from "./ui";

const RELATED_HEADING = "## Related Articles";

/** Add a link to a "Related Articles" section, placed before FAQs / Further Reading. */
export function insertRelatedLink(content, { title, url }) {
  const item = `- [${title.replace(/[[\]{}<>]/g, "")}](${url})`;
  if (content.includes(`](${url})`)) return content;
  if (content.includes(RELATED_HEADING)) {
    return content.replace(RELATED_HEADING, `${RELATED_HEADING}\n\n${item}`).replace(/(- \[[^\n]*\n)\n(- \[)/g, "$1$2");
  }
  const section = `${RELATED_HEADING}\n\n${item}\n\n`;
  const anchor = content.search(/^## (Frequently Asked Questions|Further Reading)\s*$/m);
  return anchor >= 0 ? content.slice(0, anchor) + section + content.slice(anchor) : `${content.trimEnd()}\n\n${section}`;
}

export default function LinksPanel({ draft, suggestions, loading, onRefresh, onInsert }) {
  if (!draft.content) return null;
  return (
    <Card
      title="6. Internal links"
      subtitle="Suggestions from your existing posts, based on shared tags and keywords."
      actions={
        <Button onClick={onRefresh} busy={loading}>
          Refresh
        </Button>
      }
    >
      {suggestions.length === 0 ? (
        <p className="text-sm text-gray">{loading ? "Finding related posts…" : "No closely related posts found. Try adding tags or keywords."}</p>
      ) : (
        <ul className="divide-y divide-dark/10 dark:divide-light/10">
          {suggestions.map((s) => {
            const linked = draft.content.includes(`](${s.url})`);
            return (
              <li key={s.slug} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <a href={s.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-dark underline-offset-2 hover:underline dark:text-light">
                    {s.title}
                  </a>
                  <span className="text-xs text-gray">{s.reason}</span>
                </div>
                {linked ? (
                  <Badge tone="green">Linked</Badge>
                ) : (
                  <Button onClick={() => onInsert(s)} className="shrink-0">
                    Insert
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
