"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiSend, apiStream, setStudioPassword } from "./api";
import { Button, Notice, Badge, inputClass, Card } from "./ui";
import BriefPanel from "./BriefPanel";
import OutlinePanel from "./OutlinePanel";
import EditorPanel from "./EditorPanel";
import { SeoPanel, ScoreCard } from "./SeoPanel";
import ImagePanel from "./ImagePanel";
import LinksPanel, { insertRelatedLink } from "./LinksPanel";
import LibraryPanel from "./LibraryPanel";
import PublishDialog from "./PublishDialog";
import { analyzeSeo, parseFaqsFromMarkdown, slugify } from "@/src/lib/blog-studio/seo";
import { outlineToText, textToOutline } from "@/src/lib/blog-studio/outline";
import { LENGTHS } from "@/src/lib/blog-studio/options";
import { cx } from "@/src/utils";

const toList = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => s.trim()).filter(Boolean);
const toText = (v) => (Array.isArray(v) ? v.join(", ") : v || "");

function emptyDraft() {
  return {
    id: null,
    topic: "",
    brief: { focusKeyword: "", keywords: "", audience: "", tone: "professional", length: "medium", researchNotes: "", referenceUrls: "" },
    research: [],
    outlineText: "",
    content: "",
    seo: { title: "", seoTitle: "", description: "", focusKeyword: "", keywords: "", tags: "", slug: "", imageAlt: "", imageQuery: "" },
    image: null,
    status: "draft",
    publishedSlug: null,
  };
}

/** Server draft -> editor state (lists become comma-separated text). */
function fromServer(d) {
  const base = emptyDraft();
  return {
    ...base,
    ...d,
    brief: { ...base.brief, ...d.brief, keywords: toText(d.brief?.keywords) },
    seo: { ...base.seo, ...d.seo, keywords: toText(d.seo?.keywords), tags: toText(d.seo?.tags) },
    research: d.research || [],
    image: d.image || null,
  };
}

/** Normalise SEO coming from the generator into editor state. */
function seoFromServer(seo) {
  return { ...seo, keywords: toText(seo.keywords), tags: toText(seo.tags) };
}

export default function BlogStudio() {
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [model, setModel] = useState("");
  const [view, setView] = useState("write");

  const [draft, setDraft] = useState(emptyDraft);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [useResearch, setUseResearch] = useState(true);

  const [suggestions, setSuggestions] = useState([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const [history, setHistory] = useState([]);
  const [libraryLoading, setLibraryLoading] = useState(false);

  const [publishOpen, setPublishOpen] = useState(false);
  const [publishResult, setPublishResult] = useState(null);
  const [publishError, setPublishError] = useState("");

  const abortRef = useRef(null);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const update = useCallback((fn) => {
    setDraft((d) => fn(d));
    setDirty(true);
  }, []);

  const handleError = useCallback((e) => {
    if (e?.name === "AbortError") return;
    if (e?.status === 401) setNeedsPassword(true);
    setError(e?.message || String(e));
  }, []);

  // ---------- loading ----------

  const applyStatus = useCallback((s) => {
    setStatus(s);
    setStatusError("");
    setNeedsPassword(false);
    const names = s.llm.models.map((m) => m.name);
    setModel((current) => {
      if (current && names.includes(current)) return current;
      const def = s.llm.defaultModel;
      if (def && names.includes(def)) return def;
      if (def && names.includes(`${def}:latest`)) return `${def}:latest`;
      return names[0] || def || "";
    });
  }, []);

  const applyStatusError = useCallback((e) => {
    if (e.status === 401) setNeedsPassword(true);
    setStatusError(e.message);
  }, []);

  const loadStatus = useCallback(() => apiGet("/status").then(applyStatus, applyStatusError), [applyStatus, applyStatusError]);

  const loadLibrary = useCallback(async () => {
    setLibraryLoading(true);
    try {
      const [d, h] = await Promise.all([apiGet("/drafts"), apiGet("/history")]);
      setDrafts(d.drafts);
      setHistory(h.history);
    } catch (e) {
      handleError(e);
    } finally {
      setLibraryLoading(false);
    }
  }, [handleError]);

  useEffect(() => {
    // Initial data fetch; state is only set in the promise callbacks.
    let active = true;
    Promise.all([apiGet("/status"), apiGet("/drafts"), apiGet("/history")]).then(
      ([s, d, h]) => {
        if (!active) return;
        applyStatus(s);
        setDrafts(d.drafts);
        setHistory(h.history);
      },
      (e) => active && applyStatusError(e)
    );
    return () => {
      active = false;
    };
  }, [applyStatus, applyStatusError]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const llmReady = Boolean(status?.llm?.ok && model);

  // ---------- derived ----------

  const analysis = useMemo(
    () =>
      analyzeSeo({
        content: draft.content,
        seo: { ...draft.seo, keywords: toList(draft.seo.keywords), tags: toList(draft.seo.tags) },
        faqs: parseFaqsFromMarkdown(draft.content),
        image: draft.image ? { path: draft.image.path, alt: draft.image.alt } : null,
        targetWords: LENGTHS[draft.brief.length]?.words,
      }),
    [draft.content, draft.seo, draft.image, draft.brief.length]
  );

  // ---------- actions ----------

  const briefPayload = (d, research = d.research) => ({
    topic: d.topic,
    ...d.brief,
    keywords: toList(d.brief.keywords),
    research,
    model,
  });

  async function runResearch(d = draftRef.current) {
    const r = await apiSend("/research", { topic: d.topic });
    setDraft((cur) => ({ ...cur, research: r.sources }));
    setDirty(true);
    if (r.error) setNotice(r.error);
    return r.sources;
  }

  async function onResearch() {
    setBusy("research");
    setError("");
    try {
      await runResearch();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  }

  async function buildOutline(d = draftRef.current) {
    let research = d.research;
    const hasReferences = research.some((s) => s.source === "Reference link");
    // Reference links are the primary source; Wikipedia is only used without them.
    if (useResearch && !hasReferences && research.length === 0) {
      setProgress({ label: "Researching topic on Wikipedia…" });
      research = await runResearch(d);
    }
    setProgress({ label: "Generating outline…" });
    const { outline } = await apiSend("/outline", briefPayload(d, research));
    const text = outlineToText(outline);
    setDraft((cur) => ({ ...cur, outlineText: text }));
    setDirty(true);
    return { outline, research };
  }

  async function onOutline() {
    setBusy("outline");
    setError("");
    try {
      await buildOutline();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  async function saveDraftObject(d) {
    const payload = {
      ...d,
      ...(d.id ? {} : { id: undefined }),
      brief: { ...d.brief, keywords: toList(d.brief.keywords) },
      seo: { ...d.seo, keywords: toList(d.seo.keywords), tags: toList(d.seo.tags) },
      model,
      faqs: parseFaqsFromMarkdown(d.content),
      stats: { words: analysis.stats.words, score: analysis.score },
    };
    const { draft: saved } = await apiSend("/drafts", payload);
    setDraft((cur) => ({ ...cur, id: saved.id, status: saved.status }));
    setDirty(false);
    return saved;
  }

  async function runGeneration(outline, research, d = draftRef.current) {
    const controller = new AbortController();
    abortRef.current = controller;
    let finalEvent = null;
    await apiStream(
      "/generate",
      { ...briefPayload(d, research), outline },
      (ev) => {
        if (ev.type === "progress") setProgress(ev);
        else if (ev.type === "partial") setDraft((cur) => ({ ...cur, content: ev.content }));
        else if (ev.type === "warning") setNotice(ev.message);
        else if (ev.type === "error") throw new Error(ev.error);
        else if (ev.type === "done") finalEvent = ev;
      },
      { signal: controller.signal }
    );
    if (!finalEvent) throw new Error("Generation ended unexpectedly.");

    const next = {
      ...draftRef.current,
      content: finalEvent.content,
      seo: {
        ...seoFromServer(finalEvent.seo),
        // keep a slug that is already published so re-publishing updates the same post
        slug: draftRef.current.publishedSlug || finalEvent.seo.slug,
      },
    };
    setDraft(next);
    setDirty(true);
    setNotice(`Article generated in ${Math.round(finalEvent.durationMs / 1000)}s. Review it, fact-check, then save or publish.`);
    try {
      await saveDraftObject(next);
    } catch (e) {
      handleError(e);
    }
    fetchLinks(next);
    loadLibrary();
  }

  async function onWrite() {
    const outline = textToOutline(draftRef.current.outlineText);
    if (!outline.title || outline.sections.length < 2) {
      setError("The outline needs a # title line and at least two ## sections.");
      return;
    }
    if (draftRef.current.content && !window.confirm("Replace the current article with a newly generated one?")) return;
    setBusy("generate");
    setError("");
    try {
      await runGeneration(outline, draftRef.current.research);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
      setProgress(null);
      abortRef.current = null;
    }
  }

  async function onQuickGenerate() {
    if (draftRef.current.content && !window.confirm("Replace the current article with a newly generated one?")) return;
    setBusy("quick");
    setError("");
    try {
      const { outline, research } = await buildOutline();
      await runGeneration(outline, research);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
      setProgress(null);
      abortRef.current = null;
    }
  }

  /** Links-only flow: read the pages, work out the brief, then outline + write. */
  async function onGenerateFromLinks() {
    const d0 = draftRef.current;
    const urls = String(d0.brief.referenceUrls || "")
      .split(/[\s,]+/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (!urls.length) {
      setError("Paste 1 to 3 links (one per line) first.");
      return;
    }
    if (urls.length > 3) {
      setError("Use at most 3 reference links.");
      return;
    }
    if (d0.content && !window.confirm("Replace the current article with a newly generated one?")) return;
    setBusy("links");
    setError("");
    setNotice("");
    try {
      setProgress({ label: `Reading ${urls.length} reference link${urls.length > 1 ? "s" : ""}…` });
      const r = await apiSend("/references", { urls, model, deriveBrief: !d0.topic.trim() });
      if (r.errors.length) {
        setNotice(`Skipped ${r.errors.length} link${r.errors.length > 1 ? "s" : ""}:\n${r.errors.map((e) => `${e.url} - ${e.error}`).join("\n")}`);
      }
      const b = r.brief || {};
      // Only fill fields the author left empty.
      const d = {
        ...d0,
        topic: d0.topic.trim() || b.topic || "",
        brief: {
          ...d0.brief,
          focusKeyword: d0.brief.focusKeyword || b.focusKeyword || "",
          keywords: d0.brief.keywords || toText(b.keywords),
          audience: d0.brief.audience || b.audience || "",
          tone: d0.brief.tone === "professional" && b.tone ? b.tone : d0.brief.tone,
        },
        research: r.sources,
      };
      setDraft(d);
      setDirty(true);
      const { outline, research } = await buildOutline(d);
      await runGeneration(outline, research, d);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
      setProgress(null);
      abortRef.current = null;
    }
  }

  function onCancel() {
    abortRef.current?.abort();
    setNotice("Generation cancelled. Partial text was kept in the editor.");
  }

  async function onRegenerateSeo() {
    setBusy("seo");
    setError("");
    try {
      const d = draftRef.current;
      const { seo } = await apiSend("/seo", { ...briefPayload(d), title: d.seo.title || d.topic, content: d.content });
      update((cur) => ({
        ...cur,
        seo: { ...seoFromServer(seo), title: cur.seo.title || seo.title, slug: cur.publishedSlug || cur.seo.slug || seo.slug },
      }));
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  }

  async function fetchLinks(d = draftRef.current) {
    setLinksLoading(true);
    try {
      const { suggestions: s } = await apiSend("/links", {
        title: d.seo.title || d.topic,
        focusKeyword: d.seo.focusKeyword || d.brief.focusKeyword,
        keywords: toList(d.seo.keywords),
        tags: toList(d.seo.tags),
        content: d.content,
        slug: d.publishedSlug || "",
      });
      setSuggestions(s);
    } catch (e) {
      handleError(e);
    } finally {
      setLinksLoading(false);
    }
  }

  async function onSave() {
    setBusy("save");
    setError("");
    try {
      const d = draftRef.current;
      if (!d.topic.trim()) throw new Error("Add a topic before saving.");
      const withSlug = d.seo.slug ? d : { ...d, seo: { ...d.seo, slug: slugify(d.seo.title || d.topic) } };
      if (withSlug !== d) setDraft(withSlug);
      await saveDraftObject(withSlug);
      setNotice("Draft saved.");
      loadLibrary();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  }

  async function onPublish(publishAt) {
    setBusy("publish");
    setPublishError("");
    try {
      const saved = await saveDraftObject(draftRef.current);
      const { result } = await apiSend("/publish", { draftId: saved.id, confirm: true, publishAt });
      setPublishResult(result);
      setDraft((cur) => ({ ...cur, status: result.scheduled ? "scheduled" : "published", publishedSlug: result.slug }));
      setDirty(false);
      loadLibrary();
    } catch (e) {
      if (e.status === 401) setNeedsPassword(true);
      setPublishError(e.message);
    } finally {
      setBusy(null);
    }
  }

  function confirmDiscard() {
    return !dirty || window.confirm("You have unsaved changes. Discard them?");
  }

  function onNew() {
    if (busy || !confirmDiscard()) return;
    setDraft(emptyDraft());
    setDirty(false);
    setSuggestions([]);
    setError("");
    setNotice("");
    setView("write");
  }

  async function onOpenDraft(id) {
    if (!confirmDiscard()) return;
    try {
      const { draft: d } = await apiGet(`/drafts/${id}`);
      const next = fromServer(d);
      setDraft(next);
      setDirty(false);
      setError("");
      setNotice("");
      setView("write");
      if (d.model) setModel((cur) => (status?.llm?.models?.some((m) => m.name === d.model) ? d.model : cur));
      if (next.content) fetchLinks(next);
      else setSuggestions([]);
    } catch (e) {
      handleError(e);
    }
  }

  async function onDeleteDraft(d) {
    if (!window.confirm(`Delete the draft "${d.title || d.topic}"? Published posts in /content are not affected.`)) return;
    try {
      await apiSend(`/drafts/${d.id}`, undefined, { method: "DELETE" });
      if (draftRef.current.id === d.id) {
        setDraft(emptyDraft());
        setDirty(false);
      }
      loadLibrary();
    } catch (e) {
      handleError(e);
    }
  }

  function submitPassword(e) {
    e.preventDefault();
    setStudioPassword(passwordInput);
    setPasswordInput("");
    loadStatus().then(loadLibrary);
  }

  // ---------- render ----------

  if (needsPassword) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-sm items-center px-5">
        <Card title="Blog Studio" subtitle="Enter the studio password (BLOG_STUDIO_PASSWORD)." className="w-full">
          <form onSubmit={submitPassword} className="space-y-3">
            <input type="password" className={inputClass} value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} autoFocus aria-label="Password" />
            <Button type="submit" variant="primary" className="w-full">
              Unlock
            </Button>
            {statusError && <Notice kind="error">{statusError}</Notice>}
          </form>
        </Card>
      </main>
    );
  }

  const llm = status?.llm;
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8 text-dark dark:text-light">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">AI Blog Studio</h1>
          <p className="text-sm text-gray">Free, self-hosted blog generation with local open-source models.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={onNew} disabled={Boolean(busy)}>
            + Generate new blog
          </Button>
          <div className="flex rounded-lg border border-dark/20 p-0.5 dark:border-light/30">
            {["write", "library"].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setView(v);
                  if (v === "library") loadLibrary();
                }}
                className={cx("rounded-md px-3 py-1.5 text-sm capitalize", view === v ? "bg-dark text-light dark:bg-light dark:text-dark" : "")}
              >
                {v === "library" ? `Drafts & history (${drafts.length})` : "Editor"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* AI status bar */}
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-dark/15 px-4 py-3 text-sm dark:border-light/20">
        {!status && !statusError && <span className="text-gray">Checking AI status…</span>}
        {statusError && <span className="text-red-500">{statusError}</span>}
        {llm && (
          <>
            <Badge tone={llm.ok ? "green" : "red"}>{llm.ok ? "AI online" : "AI offline"}</Badge>
            <span className="text-gray">
              {llm.provider} · {llm.baseUrl}
            </span>
            {llm.ok && llm.models.length > 0 && (
              <label className="flex items-center gap-2">
                <span className="text-gray">Model</span>
                <select className={cx(inputClass, "!w-auto py-1")} value={model} onChange={(e) => setModel(e.target.value)} disabled={Boolean(busy)}>
                  {llm.models.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                      {m.size ? ` (${(m.size / 1e9).toFixed(1)} GB)` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button variant="ghost" className="!py-1" onClick={loadStatus}>
              Re-check
            </Button>
            {(llm.error || llm.warning) && <span className="w-full text-xs text-amber-600 dark:text-amber-400">{llm.error || llm.warning}</span>}
          </>
        )}
      </div>

      <div className="mt-4 space-y-2">
        <Notice kind="error" onClose={() => setError("")}>
          {error}
        </Notice>
        <Notice kind="info" onClose={() => setNotice("")}>
          {notice}
        </Notice>
      </div>

      {view === "library" ? (
        <div className="mt-5">
          <LibraryPanel drafts={drafts} history={history} currentId={draft.id} onOpen={onOpenDraft} onDelete={onDeleteDraft} onRefresh={loadLibrary} loading={libraryLoading} />
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            <BriefPanel
              draft={draft}
              update={update}
              busy={busy}
              llmReady={llmReady}
              useResearch={useResearch}
              setUseResearch={setUseResearch}
              onResearch={onResearch}
              onOutline={onOutline}
              onQuickGenerate={onQuickGenerate}
              onGenerateFromLinks={onGenerateFromLinks}
              onRemoveSource={(url) => update((d) => ({ ...d, research: d.research.filter((s) => s.url !== url) }))}
            />
            {(busy === "quick" || busy === "links") && !draft.content && progress && (
              <Notice kind="info">{progress.label}</Notice>
            )}
            <OutlinePanel draft={draft} update={update} busy={busy} llmReady={llmReady} onWrite={onWrite} onRegenerate={onOutline} />
            {!draft.content && !busy && (
              <Card title="Write manually" subtitle="No AI available or prefer to write yourself? Start with an empty article.">
                <Button onClick={() => update((d) => ({ ...d, content: "Write your introduction here.\n\n## First section\n\n" }))} disabled={!draft.topic.trim()}>
                  Start blank article
                </Button>
              </Card>
            )}
            <EditorPanel draft={draft} update={update} busy={busy} progress={progress} stats={analysis.stats} onCancel={onCancel} />
            <SeoPanel draft={draft} update={update} busy={busy} llmReady={llmReady} onRegenerate={onRegenerateSeo} />
            <ImagePanel draft={draft} update={update} providers={status?.images} busy={busy} />
            <LinksPanel
              draft={draft}
              suggestions={suggestions}
              loading={linksLoading}
              onRefresh={() => fetchLinks()}
              onInsert={(s) => update((d) => ({ ...d, content: insertRelatedLink(d.content, s) }))}
            />
          </div>

          <aside className="space-y-5 lg:sticky lg:top-4 lg:self-start">
            <Card title="Actions">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={draft.status === "published" ? "green" : draft.status === "scheduled" ? "accent" : "neutral"}>{draft.status}</Badge>
                {dirty ? <span className="text-amber-600 dark:text-amber-400">Unsaved changes</span> : draft.id ? <span className="text-gray">Saved</span> : null}
              </div>
              <div className="grid gap-2">
                <Button onClick={onSave} busy={busy === "save"} disabled={Boolean(busy) || !draft.topic.trim()}>
                  Save draft
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setPublishResult(null);
                    setPublishError("");
                    setPublishOpen(true);
                  }}
                  disabled={Boolean(busy) || !draft.content.trim()}
                >
                  {draft.publishedSlug ? "Update published post…" : "Publish…"}
                </Button>
              </div>
              <p className="mt-3 text-xs text-gray">Nothing is published automatically. Publishing writes an MDX file to /content after your confirmation.</p>
            </Card>
            {draft.content && <ScoreCard analysis={analysis} />}
          </aside>
        </div>
      )}

      {publishOpen && (
        <PublishDialog
          draft={draft}
          analysis={analysis}
          busy={busy === "publish"}
          result={publishResult}
          error={publishError}
          onConfirm={onPublish}
          onClose={() => setPublishOpen(false)}
        />
      )}
    </main>
  );
}
