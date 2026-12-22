import fs from "fs/promises";
import path from "path";
import matter from "gray-matter";
import { getStudioConfig } from "./config";
import { isValidSlug } from "./seo";

/** Read existing posts straight from /content (works in dev without a rebuild). */
export async function listExistingPosts() {
  const { paths } = getStudioConfig();
  let entries = [];
  try {
    entries = await fs.readdir(paths.content, { withFileTypes: true });
  } catch {
    return [];
  }
  const posts = await Promise.all(
    entries
      .filter((e) => e.isDirectory())
      .map(async (e) => {
        try {
          const raw = await fs.readFile(path.join(paths.content, e.name, "index.mdx"), "utf8");
          const { data, content } = matter(raw);
          return {
            slug: e.name,
            url: `/blogs/${e.name}`,
            title: String(data.title || e.name),
            description: String(data.description || ""),
            tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
            keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
            isPublished: data.isPublished !== false,
            publishedAt: data.publishedAt ? new Date(data.publishedAt).toISOString() : null,
            headings: [...content.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1]).slice(0, 20),
          };
        } catch {
          return null;
        }
      })
  );
  return posts.filter(Boolean);
}

export async function postExists(slug) {
  if (!isValidSlug(slug)) return false;
  const { paths } = getStudioConfig();
  try {
    await fs.access(path.join(paths.content, slug, "index.mdx"));
    return true;
  } catch {
    return false;
  }
}

// Generic title words that say nothing about the subject of a post.
const GENERIC = new Set(
  "the and for with from your you how what why when which this that into using use guide tips best ways way top complete introduction tutorial step steps easy simple learn about all any can are does more most new code example examples".split(" ")
);

const tokenize = (s) =>
  (String(s || "")
    .toLowerCase()
    .match(/[a-z0-9+#.]{3,}/g) || []).filter((t) => !GENERIC.has(t));

/**
 * Suggest internal links by scoring overlap between the draft's keywords/tags/title
 * and each existing post. Deterministic - no AI involved.
 */
export async function suggestInternalLinks({ title = "", focusKeyword = "", keywords = [], tags = [], content = "", excludeSlug = "" }, limit = 6) {
  const posts = (await listExistingPosts()).filter((p) => p.isPublished && p.slug !== excludeSlug);
  const draftTerms = new Map();
  const addTerms = (text, weight) => tokenize(text).forEach((t) => draftTerms.set(t, (draftTerms.get(t) || 0) + weight));
  addTerms(title, 3);
  addTerms(focusKeyword, 4);
  keywords.forEach((k) => addTerms(k, 2));
  tags.forEach((t) => addTerms(t, 3));
  addTerms(content.slice(0, 6000), 0.2);

  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  const scored = posts.map((p) => {
    const postTerms = new Set([...tokenize(p.title), ...tokenize(p.description), ...p.tags.flatMap(tokenize), ...p.headings.flatMap(tokenize)]);
    let score = 0;
    const matched = [];
    for (const [term, w] of draftTerms) {
      if (postTerms.has(term)) {
        score += w;
        if (w >= 2) matched.push(term);
      }
    }
    const sharedTags = p.tags.filter((t) => tagSet.has(t.toLowerCase()));
    score += sharedTags.length * 5;
    const alreadyLinked = content.includes(`/blogs/${p.slug}`);
    return {
      slug: p.slug,
      url: p.url,
      title: p.title,
      score: Math.round(score * 10) / 10,
      reason: sharedTags.length
        ? `Shares tag${sharedTags.length > 1 ? "s" : ""}: ${sharedTags.join(", ")}`
        : matched.length
          ? `Related terms: ${[...new Set(matched)].slice(0, 4).join(", ")}`
          : "Weak match",
      alreadyLinked,
    };
  });
  return scored
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
