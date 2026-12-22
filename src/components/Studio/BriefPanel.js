"use client";

import { TONES, LENGTHS } from "@/src/lib/blog-studio/options";
import { Card, Field, Button, inputClass, Badge } from "./ui";

export default function BriefPanel({ draft, update, busy, llmReady, useResearch, setUseResearch, onResearch, onOutline, onQuickGenerate, onRemoveSource }) {
  const brief = draft.brief;
  const setBrief = (patch) => update((d) => ({ ...d, brief: { ...d.brief, ...patch } }));
  const working = Boolean(busy);
  const canGenerate = draft.topic.trim().length >= 3 && llmReady && !working;

  return (
    <Card title="1. Topic & brief" subtitle="Describe what to write. Only the topic is required.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Topic, keyword or working title *" className="sm:col-span-2">
          <input
            className={inputClass}
            value={draft.topic}
            maxLength={200}
            placeholder="e.g. How to use Python generators for memory-efficient data pipelines"
            onChange={(e) => update((d) => ({ ...d, topic: e.target.value }))}
            disabled={working}
          />
        </Field>
        <Field label="Focus keyword" hint="Leave blank to let the AI choose.">
          <input className={inputClass} value={brief.focusKeyword} maxLength={80} placeholder="python generators" onChange={(e) => setBrief({ focusKeyword: e.target.value })} disabled={working} />
        </Field>
        <Field label="Secondary keywords" hint="Comma separated.">
          <input className={inputClass} value={brief.keywords} placeholder="yield, lazy evaluation, iterators" onChange={(e) => setBrief({ keywords: e.target.value })} disabled={working} />
        </Field>
        <Field label="Writing tone">
          <select className={inputClass} value={brief.tone} onChange={(e) => setBrief({ tone: e.target.value })} disabled={working}>
            {Object.keys(TONES).map((t) => (
              <option key={t} value={t}>
                {t[0].toUpperCase() + t.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Article length">
          <select className={inputClass} value={brief.length} onChange={(e) => setBrief({ length: e.target.value })} disabled={working}>
            {Object.entries(LENGTHS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Target audience" className="sm:col-span-2">
          <input className={inputClass} value={brief.audience} maxLength={200} placeholder="Intermediate Python developers" onChange={(e) => setBrief({ audience: e.target.value })} disabled={working} />
        </Field>
        <Field
          label="Your notes, facts & sources (optional)"
          hint="Anything here is treated as accurate and preferred over the model's own knowledge. Paste verified facts, links or code you want included."
          className="sm:col-span-2"
        >
          <textarea className={`${inputClass} min-h-[90px]`} value={brief.researchNotes} maxLength={8000} onChange={(e) => setBrief({ researchNotes: e.target.value })} disabled={working} />
        </Field>
      </div>

      <div className="mt-4 rounded-lg border border-dark/10 dark:border-light/15 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm text-dark dark:text-light">
            <input type="checkbox" className="rounded text-accent" checked={useResearch} onChange={(e) => setUseResearch(e.target.checked)} disabled={working} />
            Research the topic on Wikipedia first
          </label>
          <Button onClick={onResearch} busy={busy === "research"} disabled={working || draft.topic.trim().length < 3}>
            Research now
          </Button>
        </div>
        {draft.research.length > 0 && (
          <ul className="mt-3 space-y-2">
            {draft.research.map((s) => (
              <li key={s.url} className="rounded-md bg-dark/5 dark:bg-light/5 p-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Badge tone="green">Researched · {s.source}</Badge>{" "}
                    <a href={s.url} target="_blank" rel="noreferrer noopener" className="font-medium text-accent dark:text-accentDark underline break-words">
                      {s.title}
                    </a>
                  </div>
                  <button type="button" className="text-xs text-gray hover:text-red-500" onClick={() => onRemoveSource(s.url)} disabled={working}>
                    Remove
                  </button>
                </div>
                <p className="mt-1 line-clamp-3 text-gray">{s.extract}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray">
          Researched sources are real and linked. Everything else in the article is AI-generated and must be fact-checked before publishing.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={onOutline} busy={busy === "outline"} disabled={!canGenerate}>
          Generate outline
        </Button>
        <Button onClick={onQuickGenerate} busy={busy === "quick"} disabled={!canGenerate}>
          Generate full blog (skip outline review)
        </Button>
      </div>
      {!llmReady && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">AI generation is unavailable until a local model is reachable (see status above). You can still write manually.</p>}
    </Card>
  );
}
