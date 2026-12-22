"use client";

import { Card, Button, inputClass } from "./ui";

export default function OutlinePanel({ draft, update, busy, llmReady, onWrite, onRegenerate }) {
  if (!draft.outlineText && busy !== "outline") return null;
  const working = Boolean(busy);
  return (
    <Card
      title="2. Review the outline"
      subtitle="Edit freely: # title, > angle, ## sections, ### subheadings, - points to cover."
      actions={
        <Button onClick={onRegenerate} busy={busy === "outline"} disabled={working || !llmReady}>
          Regenerate
        </Button>
      }
    >
      <textarea
        aria-label="Outline"
        className={`${inputClass} min-h-[260px] font-mono text-[13px] leading-relaxed`}
        value={draft.outlineText}
        onChange={(e) => update((d) => ({ ...d, outlineText: e.target.value }))}
        disabled={working}
        spellCheck={false}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" onClick={onWrite} busy={busy === "generate"} disabled={working || !llmReady || !draft.outlineText.trim()}>
          {draft.content ? "Rewrite article from outline" : "Write article from outline"}
        </Button>
      </div>
    </Card>
  );
}
