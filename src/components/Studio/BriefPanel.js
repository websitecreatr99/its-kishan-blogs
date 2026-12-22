"use client";

import { TONES, LENGTHS } from "@/src/lib/blog-studio/options";
import { Card, Field, Button, inputClass, Badge } from "./ui";

const countLinks = (text) => String(text || "").split(/[\s,]+/).filter(Boolean).length;

export default function BriefPanel({
  draft,
  update,
  busy,
  llmReady,
  useResearch,
  setUseResearch,
  onResearch,
  onOutline,
  onQuickGenerate,
  onGenerateFromLinks,
  onRemoveSource,
}) {
  const brief = draft.brief;
  const setBrief = (patch) => update((d) => ({ ...d, brief: { ...d.brief, ...patch } }));
  const working = Boolean(busy);
  const links = countLinks(brief.referenceUrls);
  const canGenerateFromTopic = draft.topic.trim().length >= 3 && llmReady && !working;
  const canGenerateFromLinks = links >= 1 && links <= 3 && llmReady && !working;

  return (
    <Card title="1. Reference links" subtitle="Paste 2-3 articles or docs pages about the subject. The studio reads them and writes one new, original post.">
      <Field
        label="Links (one per line, up to 3)"
        hint="Public web pages only. Pages behind a login or that need JavaScript to show text cannot be read."
        counter={<span className={`text-xs ${links > 3 ? "text-red-500" : "text-gray"}`}>{links}/3</span>}
      >
        <textarea
          className={`${inputClass} min-h-[96px] font-mono text-[13px]`}
          value={brief.referenceUrls}
          placeholder={"https://docs.python.org/3/howto/functional.html\nhttps://realpython.com/introduction-to-python-generators/"}
          onChange={(e) => setBrief({ referenceUrls: e.target.value })}
          disabled={working}
          spellCheck={false}
        />
      </Field>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={onGenerateFromLinks} busy={busy === "links"} disabled={!canGenerateFromLinks}>
          Generate blog from links
        </Button>
        <span className="text-xs text-gray">Topic, keywords and audience are worked out from the pages automatically.</span>
      </div>

      {draft.research.length > 0 && (
        <ul className="mt-4 space-y-2">
          {draft.research.map((s) => (
            <li key={s.url} className="rounded-md bg-dark/5 p-2 text-sm dark:bg-light/5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Badge tone={s.source === "Reference link" ? "accent" : "green"}>{s.source === "Reference link" ? "Your reference" : `Researched · ${s.source}`}</Badge>{" "}
                  <a href={s.url} target="_blank" rel="noreferrer noopener" className="break-words font-medium text-accent underline dark:text-accentDark">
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
        The AI rewrites the material in its own words and lists your links under &quot;Further Reading&quot;. Always check the result against the sources before publishing.
      </p>

      <details className="group mt-5 rounded-lg border border-dark/10 dark:border-light/15">
        <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-dark dark:text-light">
          Optional settings: topic, keywords, tone, length, notes
        </summary>
        <div className="border-t border-dark/10 p-3 dark:border-light/15">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Topic or working title" hint="Leave empty when using links - it is filled in for you." className="sm:col-span-2">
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
            <Field label="Writing tone" hint="Left on Professional, a tone suited to the links is chosen.">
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
            <Field label="Your notes, facts & sources" hint="Treated as accurate and preferred over the model's own knowledge." className="sm:col-span-2">
              <textarea className={`${inputClass} min-h-[80px]`} value={brief.researchNotes} maxLength={8000} onChange={(e) => setBrief({ researchNotes: e.target.value })} disabled={working} />
            </Field>
          </div>

          <div className="mt-4 rounded-lg border border-dark/10 p-3 dark:border-light/15">
            <p className="mb-2 text-sm font-medium text-dark dark:text-light">Write from a topic instead of links</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-dark dark:text-light">
                <input type="checkbox" className="rounded text-accent" checked={useResearch} onChange={(e) => setUseResearch(e.target.checked)} disabled={working} />
                Research the topic on Wikipedia first
              </label>
              <Button onClick={onResearch} busy={busy === "research"} disabled={working || draft.topic.trim().length < 3}>
                Research now
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={onOutline} busy={busy === "outline"} disabled={!canGenerateFromTopic}>
                Generate outline
              </Button>
              <Button onClick={onQuickGenerate} busy={busy === "quick"} disabled={!canGenerateFromTopic}>
                Generate full blog from topic
              </Button>
            </div>
          </div>
        </div>
      </details>

      {!llmReady && (
        <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
          AI generation is unavailable until a local model is reachable (see status above). You can still write manually.
        </p>
      )}
    </Card>
  );
}
