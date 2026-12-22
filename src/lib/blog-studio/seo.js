import { slug as githubSlug } from "github-slugger";

/**
 * Deterministic SEO helpers. Pure module (no Node APIs) so the dashboard can
 * re-score the article live in the browser as the user edits.
 */

export const LIMITS = {
  seoTitle: { min: 30, max: 60 },
  metaDescription: { min: 120, max: 160 },
  slugMaxWords: 8,
};

const STOP_WORDS = new Set(
  "a an and are as at be but by for from how in into is it its of on or that the this to was what when where which who why will with your you".split(" ")
);

/** URL slug consistent with the site's existing slugs (github-slugger, lowercase, hyphenated). */
export function slugify(text, maxWords = LIMITS.slugMaxWords) {
  const ascii = String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents: "Ünïcode" -> "Unicode"
    .replace(/\+\+/g, " plus plus ")
    .replace(/#/g, " sharp ");
  const words = githubSlug(ascii)
    .replace(/[^a-z0-9-]/g, "")
    .split("-")
    .filter(Boolean);
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  const chosen = (meaningful.length >= 3 ? meaningful : words).slice(0, maxWords);
  return chosen.join("-").replace(/-+/g, "-").slice(0, 90).replace(/-$/, "");
}

export function isValidSlug(s) {
  return typeof s === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 120;
}

function stripMarkdown(md) {
  return String(md || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_>|~-]+/g, " ");
}

function countPhrase(text, phrase) {
  if (!phrase) return 0;
  const escaped = phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return (text.toLowerCase().match(new RegExp(`\\b${escaped}\\b`, "g")) || []).length;
}

/** Fraction of repeated 5-word shingles - a cheap signal for repetitive AI text. */
function repetitionRatio(words) {
  if (words.length < 60) return 0;
  const seen = new Map();
  for (let i = 0; i + 5 <= words.length; i++) {
    const key = words.slice(i, i + 5).join(" ");
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  let repeated = 0;
  for (const c of seen.values()) if (c > 1) repeated += c - 1;
  return repeated / Math.max(1, words.length - 4);
}

export function articleStats(content) {
  const plain = stripMarkdown(content);
  const words = plain.toLowerCase().match(/[a-z0-9'’]+/g) || [];
  const sentences = plain.split(/[.!?]+\s/).filter((s) => s.trim().split(/\s+/).length > 2);
  const headings = [...String(content || "").matchAll(/^(#{1,6})\s+(.+)$/gm)].map((m) => ({
    level: m[1].length,
    text: m[2].trim(),
  }));
  return {
    words: words.length,
    readingMinutes: Math.max(1, Math.round(words.length / 225)),
    avgSentenceLength: sentences.length ? Math.round(words.length / sentences.length) : 0,
    headings,
    internalLinks: (String(content || "").match(/\]\(\/blogs\/[^)]+\)/g) || []).length,
    externalLinks: (String(content || "").match(/\]\(https?:\/\/[^)]+\)/g) || []).length,
    repetition: repetitionRatio(words),
    plain,
    wordList: words,
  };
}

/**
 * Produce an SEO checklist + 0-100 score.
 * @param {{content:string, seo:object, faqs?:Array, image?:object, targetWords?:number}} draft
 */
export function analyzeSeo({ content = "", seo = {}, faqs = [], image = null, targetWords = 0 }) {
  const stats = articleStats(content);
  const kw = (seo.focusKeyword || "").trim().toLowerCase();
  const checks = [];
  const add = (id, label, status, detail, weight = 1) => checks.push({ id, label, status, detail, weight });

  const titleLen = (seo.seoTitle || seo.title || "").length;
  add(
    "title-length",
    "SEO title length",
    titleLen >= LIMITS.seoTitle.min && titleLen <= LIMITS.seoTitle.max ? "pass" : titleLen ? "warn" : "fail",
    `${titleLen} characters (aim for ${LIMITS.seoTitle.min}-${LIMITS.seoTitle.max}).`,
    2
  );

  const descLen = (seo.description || "").length;
  add(
    "meta-length",
    "Meta description length",
    descLen >= LIMITS.metaDescription.min && descLen <= LIMITS.metaDescription.max ? "pass" : descLen ? "warn" : "fail",
    `${descLen} characters (aim for ${LIMITS.metaDescription.min}-${LIMITS.metaDescription.max}).`,
    2
  );

  add("focus-keyword", "Focus keyword set", kw ? "pass" : "fail", kw ? `"${seo.focusKeyword}"` : "Add a focus keyword.", 2);

  if (kw) {
    const inTitle = (seo.seoTitle || seo.title || "").toLowerCase().includes(kw);
    add("kw-title", "Keyword in SEO title", inTitle ? "pass" : "warn", inTitle ? "Found." : "Not found in the SEO title.", 2);

    const inDesc = (seo.description || "").toLowerCase().includes(kw);
    add("kw-meta", "Keyword in meta description", inDesc ? "pass" : "warn", inDesc ? "Found." : "Not found.");

    const slugWords = kw.split(/\s+/).map((w) => githubSlug(w)).filter((w) => !STOP_WORDS.has(w));
    const inSlug = slugWords.length > 0 && slugWords.every((w) => (seo.slug || "").includes(w));
    add("kw-slug", "Keyword in URL slug", inSlug ? "pass" : "warn", inSlug ? "Found." : "Consider adding the keyword to the slug.");

    const firstPara = stats.plain.trim().split(/\n\s*\n/)[0] || "";
    const inIntro = firstPara.toLowerCase().includes(kw);
    add("kw-intro", "Keyword in introduction", inIntro ? "pass" : "warn", inIntro ? "Found in the first paragraph." : "Mention it in the first paragraph.");

    const inHeading = stats.headings.some((h) => h.text.toLowerCase().includes(kw));
    add("kw-heading", "Keyword in a subheading", inHeading ? "pass" : "warn", inHeading ? "Found." : "Use it in at least one H2/H3.");

    const occurrences = countPhrase(stats.plain, kw);
    const density = stats.words ? (occurrences * kw.split(/\s+/).length * 100) / stats.words : 0;
    add(
      "kw-density",
      "Keyword density",
      density > 3 ? "fail" : density >= 0.3 && density <= 2.5 ? "pass" : "warn",
      `${density.toFixed(2)}% (${occurrences} uses). ${density > 3 ? "Looks keyword-stuffed - reduce it." : "Aim for 0.3-2.5%."}`,
      2
    );
  }

  const h1s = stats.headings.filter((h) => h.level === 1).length;
  const h2s = stats.headings.filter((h) => h.level === 2).length;
  add(
    "structure",
    "Heading structure",
    h1s === 0 && h2s >= 3 ? "pass" : "warn",
    h1s > 0
      ? "Remove # (H1) headings from the body - the page already renders the title as the H1."
      : `${h2s} H2 sections${h2s < 3 ? " - add more structure." : "."}`,
    2
  );

  if (targetWords) {
    const ratio = stats.words / targetWords;
    add(
      "length",
      "Article length",
      ratio >= 0.8 ? "pass" : ratio >= 0.5 ? "warn" : "fail",
      `${stats.words} words (target about ${targetWords}).`,
      2
    );
  } else {
    add("length", "Article length", stats.words >= 600 ? "pass" : "warn", `${stats.words} words.`, 2);
  }

  add(
    "readability",
    "Sentence length",
    stats.avgSentenceLength && stats.avgSentenceLength <= 22 ? "pass" : "warn",
    `Average ${stats.avgSentenceLength} words per sentence (aim for 22 or fewer).`
  );

  add(
    "repetition",
    "Repetitive phrasing",
    stats.repetition < 0.03 ? "pass" : stats.repetition < 0.07 ? "warn" : "fail",
    `${(stats.repetition * 100).toFixed(1)}% repeated 5-word phrases.`
  );

  add("internal-links", "Internal links", stats.internalLinks >= 2 ? "pass" : stats.internalLinks === 1 ? "warn" : "fail",
    `${stats.internalLinks} links to other posts on this blog (aim for 2+).`);

  add("image", "Featured image", image?.path ? "pass" : "fail", image?.path ? "Selected." : "Choose or upload a featured image.", 2);
  add("image-alt", "Image alt text", (image?.alt || seo.imageAlt) ? "pass" : "fail", (image?.alt || seo.imageAlt) ? "Present." : "Add alt text.");

  add("faqs", "FAQ section", faqs.length >= 2 ? "pass" : "warn", `${faqs.length} FAQs${faqs.length ? " (adds FAQPage structured data)" : ""}.`);

  add("tags", "Tags / category", (seo.tags || []).length ? "pass" : "fail", (seo.tags || []).length ? (seo.tags || []).join(", ") : "Add at least one tag - the first tag is the post's category.", 2);

  const total = checks.reduce((s, c) => s + c.weight, 0);
  const earned = checks.reduce((s, c) => s + (c.status === "pass" ? c.weight : c.status === "warn" ? c.weight / 2 : 0), 0);
  const { plain: _plain, wordList: _w, ...publicStats } = stats;
  return { score: Math.round((earned / total) * 100), checks, stats: publicStats };
}

/**
 * Read FAQs back out of the article body ("## Frequently Asked Questions" with
 * "### Question" + answer paragraphs). The body is the single source of truth,
 * so edits to the visible FAQ section are reflected in the FAQPage schema.
 */
export function parseFaqsFromMarkdown(md) {
  const text = String(md || "");
  const start = text.search(/^##\s+(frequently asked questions|faqs?)\s*$/im);
  if (start < 0) return [];
  const rest = text.slice(start).split("\n").slice(1).join("\n");
  const end = rest.search(/^##\s+/m);
  const section = end >= 0 ? rest.slice(0, end) : rest;
  const unescape = (s) =>
    s
      .replace(/\\([{}[\]*_`#])/g, "$1")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return section
    .split(/^###\s+/m)
    .slice(1)
    .map((block) => {
      const [q, ...a] = block.split("\n");
      return { question: unescape(q).slice(0, 200), answer: unescape(a.join("\n")).slice(0, 800) };
    })
    .filter((f) => f.question && f.answer);
}

/** Article structured data (schema.org BlogPosting). */
export function buildArticleSchema({ title, description, url, images = [], datePublished, dateModified, author, keywords = [] }) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title,
    description,
    ...(url ? { mainEntityOfPage: { "@type": "WebPage", "@id": url }, url } : {}),
    image: images,
    datePublished,
    dateModified: dateModified || datePublished,
    author: [{ "@type": "Person", name: author }],
    ...(keywords.length ? { keywords: keywords.join(", ") } : {}),
  };
}

/** FAQPage structured data; returns null when there are no FAQs. */
export function buildFaqSchema(faqs = []) {
  const items = (faqs || []).filter((f) => f?.question && f?.answer);
  if (!items.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}
