"use client";

import { useState } from "react";
import { apiGet, apiSend, apiUpload } from "./api";
import { Card, Field, Button, Notice, inputClass, Badge, Spinner } from "./ui";
import { cx } from "@/src/utils";

const PROVIDER_LABEL = { openverse: "Openverse (no key)", unsplash: "Unsplash", pexels: "Pexels" };

export default function ImagePanel({ draft, update, providers, busy }) {
  const configured = Object.entries(providers || {}).filter(([, on]) => on).map(([p]) => p);
  const [provider, setProvider] = useState(configured[0] || "openverse");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selecting, setSelecting] = useState("");
  const [error, setError] = useState("");
  const working = Boolean(busy) || Boolean(selecting);

  if (!draft.content) return null;
  const effectiveQuery = query || draft.seo.imageQuery || draft.seo.focusKeyword || draft.topic;
  const setImage = (image) => update((d) => ({ ...d, image }));

  async function search(e) {
    e?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const data = await apiGet(`/images?provider=${encodeURIComponent(provider)}&q=${encodeURIComponent(effectiveQuery)}`);
      setResults(data.results);
      if (!data.results.length) setError("No images found. Try a broader query.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function select(r) {
    setSelecting(r.id);
    setError("");
    try {
      const { image } = await apiSend("/images", { provider: r.provider, id: r.id, slug: draft.seo.slug });
      setImage({ ...image, alt: image.alt || draft.seo.imageAlt || "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setSelecting("");
    }
  }

  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSelecting("upload");
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("slug", draft.seo.slug || draft.topic);
      const { image } = await apiUpload("/images/upload", fd);
      setImage({ ...image, alt: draft.seo.imageAlt || "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setSelecting("");
    }
  }

  return (
    <Card title="5. Featured image" subtitle="Search free image libraries or upload your own (JPEG, PNG, WebP).">
      {draft.image?.path ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-[200px_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={draft.image.path} alt={draft.image.alt || ""} className="h-32 w-full rounded-lg object-cover sm:w-[200px]" />
          <div className="space-y-2">
            <Field
              label="Alt text"
              hint="Describe what the image shows for screen readers and image search."
              counter={<span className="text-xs text-gray">{(draft.image.alt || "").length}/125</span>}
            >
              <div className="flex gap-2">
                <input className={inputClass} value={draft.image.alt || ""} maxLength={200} onChange={(e) => setImage({ ...draft.image, alt: e.target.value })} />
                {draft.seo.imageAlt && (
                  <Button onClick={() => setImage({ ...draft.image, alt: draft.seo.imageAlt })} title="Use AI-suggested alt text">
                    AI
                  </Button>
                )}
              </div>
            </Field>
            <p className="text-xs text-gray">
              Saved as <code>public{draft.image.path}</code>
              {draft.image.credit && (
                <>
                  {" · "}
                  <Badge tone="accent">{draft.image.credit.license}</Badge> {draft.image.credit.text}. Attribution is added to the post automatically.
                </>
              )}
            </p>
            <Button variant="ghost" className="!px-0 text-xs" onClick={() => setImage(null)} disabled={working}>
              Remove image
            </Button>
          </div>
        </div>
      ) : (
        <Notice kind="warn">No featured image yet. Without one, the site banner image is used.</Notice>
      )}

      <form onSubmit={search} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <select className={cx(inputClass, "sm:w-48")} value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Image provider">
          {["openverse", "unsplash", "pexels"].map((p) => (
            <option key={p} value={p} disabled={!providers?.[p]}>
              {PROVIDER_LABEL[p]}
              {!providers?.[p] ? " - add API key" : ""}
            </option>
          ))}
        </select>
        <input className={inputClass} value={query} placeholder={effectiveQuery} onChange={(e) => setQuery(e.target.value)} aria-label="Image search query" />
        <Button type="submit" variant="primary" busy={loading} disabled={working || !configured.length}>
          Search
        </Button>
        <label className={cx("inline-flex cursor-pointer items-center justify-center rounded-lg border border-dark/25 px-3.5 py-2 text-sm font-medium text-dark dark:border-light/30 dark:text-light", working && "pointer-events-none opacity-50")}>
          {selecting === "upload" ? <Spinner /> : "Upload"}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={upload} />
        </label>
      </form>
      <div className="mt-2">
        <Notice kind="error" onClose={() => setError("")}>
          {error}
        </Notice>
      </div>

      {results.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {results.map((r) => (
            <li key={`${r.provider}-${r.id}`} className="group relative overflow-hidden rounded-lg border border-dark/10 dark:border-light/15">
              <button type="button" onClick={() => select(r)} disabled={working} className="block w-full text-left disabled:opacity-60">
                {/* Thumbnails are hot-linked from the provider, as their API terms require. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.thumb} alt={r.alt || ""} loading="lazy" className="h-28 w-full object-cover transition group-hover:scale-105" referrerPolicy="no-referrer" />
                <span className="block truncate px-2 py-1 text-[11px] text-gray">{r.credit.author}</span>
                {selecting === r.id && (
                  <span className="absolute inset-0 flex items-center justify-center bg-dark/50 text-light">
                    <Spinner />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {provider === "pexels" && results.length > 0 && (
        <p className="mt-2 text-xs text-gray">
          Photos provided by{" "}
          <a href="https://www.pexels.com" target="_blank" rel="noreferrer noopener" className="underline">
            Pexels
          </a>
        </p>
      )}
    </Card>
  );
}
