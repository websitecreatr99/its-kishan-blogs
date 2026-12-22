import { chat, chatJson } from "./llm";
import { outlinePrompt, introPrompt, sectionPrompt, conclusionPrompt, faqPrompt, seoPrompt, briefFromReferencesPrompt } from "./prompts";
import { normalizeOutline } from "./outline";
import { normalizeSectionBody, escapeForMdx } from "./mdx";
import { slugify, LIMITS } from "./seo";
import { postExists } from "./posts";
import { LENGTHS, TONES } from "./options";
import { StudioError, str, oneOf, strList } from "./http";

/**
 * The automation pipeline:
 *   brief -> (research) -> outline -> intro -> sections -> conclusion -> FAQs -> SEO metadata
 * Each step is a separate, small LLM call, which keeps local 7-12B models on
 * track for long articles and lets the UI show real progress.
 */

/** Validate and normalise the generation brief sent by the dashboard. */
export function parseBrief(body) {
  return {
    topic: str(body.topic, { field: "Topic", required: true, min: 3, max: 200 }),
    focusKeyword: str(body.focusKeyword, { field: "Focus keyword", max: 80 }),
    keywords: strList(body.keywords, { field: "Keywords", maxItems: 12, maxLen: 80 }),
    audience: str(body.audience, { field: "Audience", max: 200 }),
    tone: oneOf(body.tone, Object.keys(TONES), { field: "Tone", fallback: "professional" }),
    length: oneOf(body.length, Object.keys(LENGTHS), { field: "Length", fallback: "medium" }),
    researchNotes: str(body.researchNotes, { field: "Research notes", max: 8000 }),
    research: (Array.isArray(body.research) ? body.research : [])
      .slice(0, 6)
      .filter((s) => s && typeof s.url === "string" && /^https?:\/\//.test(s.url))
      .map((s) => ({
        title: String(s.title || "").slice(0, 200),
        url: s.url.slice(0, 500),
        // reference pages carry more text than Wikipedia summaries
        extract: String(s.extract || "").slice(0, s.source === "Reference link" ? 4000 : 1500),
        source: String(s.source || "Wikipedia").slice(0, 50),
      })),
    model: str(body.model, { field: "Model", max: 120 }) || undefined,
  };
}

export async function generateOutline(brief, { signal } = {}) {
  const length = LENGTHS[brief.length];
  return chatJson(outlinePrompt(brief), (o) => normalizeOutline(o, { maxSections: length.sections + 2 }), {
    model: brief.model,
    signal,
    temperature: 0.6,
  });
}

function lastParagraph(md) {
  const paras = md.trim().split(/\n\s*\n/).filter((p) => !p.startsWith("#") && !p.startsWith("```"));
  return (paras[paras.length - 1] || "").slice(-400);
}

function faqMarkdown(faqs) {
  if (!faqs.length) return "";
  return [
    "## Frequently Asked Questions",
    ...faqs.map((f) => `### ${escapeForMdx(f.question)}\n\n${escapeForMdx(f.answer)}`),
  ].join("\n\n");
}

function sourcesMarkdown(sources) {
  if (!sources.length) return "";
  return [
    "## Further Reading",
    "Sources consulted while preparing this article:",
    sources.map((s) => `- [${escapeForMdx(s.title).replace(/[[\]]/g, "")}](${s.url}) - ${s.source}`).join("\n"),
  ].join("\n\n");
}

function validateFaqs(data) {
  const faqs = (Array.isArray(data?.faqs) ? data.faqs : Array.isArray(data) ? data : [])
    .map((f) => ({ question: String(f?.question || "").trim().slice(0, 200), answer: String(f?.answer || "").trim().slice(0, 800) }))
    .filter((f) => f.question.length > 5 && f.answer.length > 20)
    .slice(0, 6);
  if (!faqs.length) throw new Error("No valid FAQs in response.");
  return faqs;
}

function trimTo(text, max) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[,;:.\s-]+$/, "")}…`;
}

async function uniqueSlug(base) {
  let s = base || "new-post";
  for (let i = 2; (await postExists(s)) && i < 50; i++) s = `${base}-${i}`;
  return s;
}

/** Turn raw model SEO output into safe, validated metadata. */
export async function normalizeSeo(raw, { title, brief, content }) {
  const firstPara = (content || "").replace(/^#.*$/gm, "").replace(/\\([{}])/g, "$1").trim().split(/\n\s*\n/)[0] || "";
  const focusKeyword = trimTo(brief.focusKeyword || raw?.focusKeyword || brief.topic, 80).toLowerCase();
  let description = trimTo(raw?.metaDescription || "", LIMITS.metaDescription.max);
  if (description.length < 70) description = trimTo(firstPara.replace(/[*_`#>[\]]/g, ""), LIMITS.metaDescription.max);
  const tags = [...new Set((Array.isArray(raw?.tags) ? raw.tags : []).map((t) => String(t).toLowerCase().trim()).filter((t) => t && t.length <= 30))].slice(0, 4);
  const keywords = [...new Set([...(brief.keywords || []), ...(Array.isArray(raw?.relatedKeywords) ? raw.relatedKeywords : [])].map((k) => String(k).trim()).filter(Boolean))].slice(0, 10);
  return {
    title,
    seoTitle: trimTo(raw?.seoTitle || title, 70),
    description,
    focusKeyword,
    keywords,
    tags: tags.length ? tags : [focusKeyword.split(" ").slice(0, 2).join(" ")],
    slug: await uniqueSlug(slugify(title)),
    imageAlt: trimTo(raw?.imageAlt || title, 125),
    imageQuery: trimTo(raw?.imageQuery || focusKeyword, 60),
  };
}

export async function generateSeo(brief, title, content, { signal } = {}) {
  const excerpt = content.replace(/```[\s\S]*?```/g, "").slice(0, 2500);
  let raw = null;
  try {
    raw = await chatJson(seoPrompt(brief, title, excerpt), (d) => {
      if (!d?.metaDescription && !d?.seoTitle) throw new Error("Missing seoTitle/metaDescription.");
      return d;
    }, { model: brief.model, signal });
  } catch (err) {
    if (err?.status === 499) throw err;
    // Fall back to deterministic metadata; the checklist will flag what needs attention.
    raw = null;
  }
  return normalizeSeo(raw, { title, brief, content });
}

/**
 * Generate the full article from an approved outline.
 * @param {(event:object)=>void} emit progress callback
 */
export async function generateArticle(brief, outline, emit = () => {}, { signal } = {}) {
  const started = Date.now();
  const opts = { model: brief.model, signal };
  const total = outline.sections.length + 4;
  let step = 0;
  const progress = (label) => emit({ type: "progress", step: ++step, total, label });

  progress("Writing introduction");
  const intro = normalizeSectionBody(await chat(introPrompt(brief, outline), opts), null);
  emit({ type: "partial", content: intro });

  const parts = [intro];
  let previousTail = lastParagraph(intro);
  for (let i = 0; i < outline.sections.length; i++) {
    const section = outline.sections[i];
    progress(`Writing section ${i + 1}/${outline.sections.length}: ${section.heading}`);
    const body = normalizeSectionBody(await chat(sectionPrompt(brief, outline, i, previousTail), opts), section.heading);
    parts.push(`## ${escapeForMdx(section.heading)}\n\n${body}`);
    previousTail = lastParagraph(body);
    emit({ type: "partial", content: parts.join("\n\n") });
  }

  progress("Writing conclusion");
  const conclusion = normalizeSectionBody(await chat(conclusionPrompt(brief, outline), opts), "Conclusion");
  parts.push(`## Conclusion\n\n${conclusion}`);

  progress("Writing FAQs");
  let faqs = [];
  try {
    faqs = await chatJson(faqPrompt(brief, outline), validateFaqs, opts);
  } catch (err) {
    if (err?.status === 499) throw err;
    emit({ type: "warning", message: `FAQs were skipped: ${err.message}` });
  }
  if (faqs.length) parts.push(faqMarkdown(faqs));
  if (brief.research.length) parts.push(sourcesMarkdown(brief.research));

  const content = parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  emit({ type: "partial", content });

  progress("Generating SEO metadata");
  const seo = await generateSeo(brief, outline.title, content, { signal });

  return { content, faqs, seo, durationMs: Date.now() - started };
}

export function assertOutline(outline) {
  try {
    return normalizeOutline(outline);
  } catch (e) {
    throw new StudioError(`Invalid outline: ${e.message}`);
  }
}

/**
 * Work out a brief (topic, keywords, audience, tone) from reference pages, so
 * the author only has to paste links. Falls back to the first page title if
 * the model's answer is unusable.
 */
export async function briefFromReferences(sources, { model, signal } = {}) {
  const fallback = {
    topic: (sources[0]?.title || "").replace(/\s+[|–—-]\s+[^|–—-]+$/, "").trim().slice(0, 200),
    focusKeyword: "",
    keywords: [],
    audience: "",
    tone: "technical",
  };
  try {
    return await chatJson(
      briefFromReferencesPrompt(sources),
      (d) => {
        const topic = String(d?.topic || "").trim();
        if (topic.length < 5) throw new Error("Missing topic.");
        return {
          topic: topic.slice(0, 200),
          focusKeyword: String(d.focusKeyword || "").trim().toLowerCase().slice(0, 80),
          keywords: (Array.isArray(d.keywords) ? d.keywords : []).map((k) => String(k).trim()).filter((k) => k && k.length <= 80).slice(0, 8),
          audience: String(d.audience || "").trim().slice(0, 200),
          tone: Object.keys(TONES).includes(d.tone) ? d.tone : "technical",
        };
      },
      { model, signal }
    );
  } catch (err) {
    if (err?.status === 499) throw err;
    if (!fallback.topic || fallback.topic.length < 3) throw err;
    return fallback;
  }
}
