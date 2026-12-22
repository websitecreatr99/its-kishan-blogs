"use client";

import { LIMITS, slugify } from "@/src/lib/blog-studio/seo";
import siteMetadata from "@/src/utils/siteMetaData";
import { Card, Field, Button, Counter, inputClass, Badge } from "./ui";
import { cx } from "@/src/utils";

export function SeoPanel({ draft, update, busy, llmReady, onRegenerate }) {
  if (!draft.content) return null;
  const seo = draft.seo;
  const set = (patch) => update((d) => ({ ...d, seo: { ...d.seo, ...patch } }));
  const working = Boolean(busy);
  const site = siteMetadata.siteUrl.replace(/\/$/, "");

  return (
    <Card
      title="4. SEO metadata"
      subtitle="Generated automatically - review and adjust."
      actions={
        <Button onClick={onRegenerate} busy={busy === "seo"} disabled={working || !llmReady}>
          Regenerate with AI
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Post title (H1)" className="sm:col-span-2" counter={<Counter value={seo.title} min={20} max={100} />}>
          <input className={inputClass} value={seo.title} maxLength={150} onChange={(e) => set({ title: e.target.value })} disabled={working} />
        </Field>
        <Field label="SEO title (browser tab / Google)" className="sm:col-span-2" counter={<Counter value={seo.seoTitle} {...LIMITS.seoTitle} />} hint="Shown in search results. Leave equal to the title if it already fits.">
          <input className={inputClass} value={seo.seoTitle} maxLength={120} onChange={(e) => set({ seoTitle: e.target.value })} disabled={working} />
        </Field>
        <Field label="Meta description" className="sm:col-span-2" counter={<Counter value={seo.description} {...LIMITS.metaDescription} />}>
          <textarea className={`${inputClass} min-h-[70px]`} value={seo.description} maxLength={320} onChange={(e) => set({ description: e.target.value })} disabled={working} />
        </Field>
        <Field label="URL slug" hint={`${site}/blogs/${seo.slug || "…"}`}>
          <div className="flex gap-2">
            <input className={inputClass} value={seo.slug} maxLength={120} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-") })} disabled={working} />
            <Button onClick={() => set({ slug: slugify(seo.title || draft.topic) })} disabled={working} title="Create from title">
              ↻
            </Button>
          </div>
        </Field>
        <Field label="Focus keyword">
          <input className={inputClass} value={seo.focusKeyword} maxLength={80} onChange={(e) => set({ focusKeyword: e.target.value })} disabled={working} />
        </Field>
        <Field label="Related keywords" hint="Comma separated. Added to meta keywords + Article schema.">
          <input className={inputClass} value={seo.keywords} onChange={(e) => set({ keywords: e.target.value })} disabled={working} />
        </Field>
        <Field label="Tags / categories" hint="Comma separated. The first tag is shown as the post category.">
          <input className={inputClass} value={seo.tags} onChange={(e) => set({ tags: e.target.value })} disabled={working} />
        </Field>
      </div>

      <div className="mt-5">
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray">Search result preview</p>
        <div className="rounded-lg border border-dark/10 dark:border-light/15 bg-white p-3 text-left">
          <p className="truncate text-xs text-[#202124]">{site.replace(/^https?:\/\//, "")} › blogs › {seo.slug || "…"}</p>
          <p className="truncate text-lg leading-snug text-[#1a0dab]">{(seo.seoTitle || seo.title || "Title").slice(0, 70)}</p>
          <p className="line-clamp-2 text-sm text-[#4d5156]">{seo.description || "Meta description…"}</p>
        </div>
      </div>
    </Card>
  );
}

const statusIcon = { pass: "✓", warn: "!", fail: "✕" };
const statusColor = {
  pass: "text-green-600 dark:text-green-400",
  warn: "text-amber-600 dark:text-amber-400",
  fail: "text-red-600 dark:text-red-400",
};

export function ScoreCard({ analysis }) {
  const { score, checks } = analysis;
  const tone = score >= 80 ? "green" : score >= 55 ? "amber" : "red";
  return (
    <Card title="SEO checklist" actions={<Badge tone={tone}>{score}/100</Badge>}>
      <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-dark/10 dark:bg-light/10">
        <div className={cx("h-full transition-all", tone === "green" ? "bg-green-500" : tone === "amber" ? "bg-amber-500" : "bg-red-500")} style={{ width: `${score}%` }} />
      </div>
      <ul className="space-y-1.5">
        {checks.map((c) => (
          <li key={c.id} className="flex gap-2 text-sm">
            <span className={cx("w-4 shrink-0 text-center font-bold", statusColor[c.status])} aria-label={c.status}>
              {statusIcon[c.status]}
            </span>
            <span className="min-w-0">
              <span className="font-medium text-dark dark:text-light">{c.label}</span>
              <span className="block text-xs text-gray">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
