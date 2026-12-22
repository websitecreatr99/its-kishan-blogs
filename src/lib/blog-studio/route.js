import { assertStudioAccess, jsonError, StudioError, str, strList } from "./http";
import { TONES, LENGTHS } from "./options";
import { assertDraftId } from "./store";

/** Wrap a route handler with the studio access gate and JSON error handling. */
export function studioRoute(handler) {
  return async (request, context) => {
    try {
      const config = assertStudioAccess(request);
      return await handler(request, context, config);
    } catch (error) {
      return jsonError(error);
    }
  };
}

const IMAGE_PATH_RE = /^\/[\w\-./ ()]+$/;

/** Validate a draft coming from the dashboard before it is written to disk. */
export function parseDraftInput(body) {
  if (!body || typeof body !== "object") throw new StudioError("Draft must be an object.");
  const seo = body.seo || {};
  const image = body.image && typeof body.image === "object" ? body.image : null;
  if (image?.path && (!IMAGE_PATH_RE.test(image.path) || image.path.includes(".."))) {
    throw new StudioError("Invalid image path.");
  }
  const credit = image?.credit && typeof image.credit === "object" ? image.credit : null;
  const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u.slice(0, 500) : undefined);
  const httpUrl = (u) => (typeof u === "string" && /^https?:\/\//.test(u) ? u.slice(0, 500) : undefined);

  return {
    ...(body.id ? { id: assertDraftId(body.id) } : {}),
    topic: str(body.topic, { field: "Topic", required: true, max: 200 }),
    brief: {
      focusKeyword: str(body.brief?.focusKeyword, { field: "Focus keyword", max: 80 }),
      keywords: strList(body.brief?.keywords, { field: "Keywords", maxItems: 12, maxLen: 80 }),
      audience: str(body.brief?.audience, { field: "Audience", max: 200 }),
      tone: Object.keys(TONES).includes(body.brief?.tone) ? body.brief.tone : "professional",
      length: Object.keys(LENGTHS).includes(body.brief?.length) ? body.brief.length : "medium",
      researchNotes: str(body.brief?.researchNotes, { field: "Research notes", max: 8000 }),
      referenceUrls: str(body.brief?.referenceUrls, { field: "Reference links", max: 3000 }),
    },
    model: str(body.model, { field: "Model", max: 120 }),
    research: (Array.isArray(body.research) ? body.research : []).slice(0, 6).map((s) => ({
      title: String(s?.title || "").slice(0, 200),
      url: httpUrl(s?.url) || "",
      extract: String(s?.extract || "").slice(0, s?.source === "Reference link" ? 4000 : 1500),
      source: String(s?.source || "").slice(0, 50),
    })).filter((s) => s.url),
    outlineText: str(body.outlineText, { field: "Outline", max: 20000 }),
    content: typeof body.content === "string" ? body.content.slice(0, 200000) : "",
    faqs: (Array.isArray(body.faqs) ? body.faqs : []).slice(0, 10).map((f) => ({
      question: String(f?.question || "").slice(0, 200),
      answer: String(f?.answer || "").slice(0, 800),
    })).filter((f) => f.question && f.answer),
    seo: {
      title: str(seo.title, { field: "Title", max: 150 }),
      seoTitle: str(seo.seoTitle, { field: "SEO title", max: 120 }),
      description: str(seo.description, { field: "Meta description", max: 320 }),
      focusKeyword: str(seo.focusKeyword, { field: "Focus keyword", max: 80 }),
      keywords: strList(seo.keywords, { field: "Keywords", maxItems: 15, maxLen: 80 }),
      tags: strList(seo.tags, { field: "Tags", maxItems: 6, maxLen: 40 }).map((t) => t.toLowerCase()),
      slug: str(seo.slug, { field: "Slug", max: 120 }).toLowerCase(),
      imageAlt: str(seo.imageAlt, { field: "Image alt", max: 200 }),
      imageQuery: str(seo.imageQuery, { field: "Image query", max: 100 }),
    },
    image: image?.path
      ? {
          path: image.path,
          alt: str(image.alt, { field: "Image alt", max: 200 }),
          source: String(image.source || "").slice(0, 30),
          credit: credit
            ? {
                text: String(credit.text || "").slice(0, 300),
                author: String(credit.author || "").slice(0, 120),
                authorUrl: safeUrl(credit.authorUrl),
                sourceUrl: safeUrl(credit.sourceUrl),
                license: String(credit.license || "").slice(0, 60),
                licenseUrl: safeUrl(credit.licenseUrl),
                providerName: String(credit.providerName || "").slice(0, 40),
              }
            : null,
        }
      : null,
    stats: body.stats && typeof body.stats === "object"
      ? { words: Number(body.stats.words) || 0, score: Number(body.stats.score) || 0 }
      : undefined,
  };
}
