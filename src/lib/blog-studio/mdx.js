import { compile } from "@mdx-js/mdx";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";

/**
 * MDX helpers: make AI output safe for the site's MDX pipeline, serialise
 * front matter, validate with the real MDX compiler and render previews.
 */

/** Apply fn to the parts of markdown that are NOT fenced or inline code. */
function mapOutsideCode(md, fn) {
  return md
    .split(/(^```[\s\S]*?^```[^\n]*$|^~~~[\s\S]*?^~~~[^\n]*$)/m)
    .map((block, i) => {
      if (i % 2 === 1) return block; // fenced code
      return block
        .split(/(`[^`\n]+`)/)
        .map((part, j) => (j % 2 === 1 ? part : fn(part)))
        .join("");
    })
    .join("");
}

/**
 * Escape characters that MDX would interpret as JSX/expressions. Used on AI
 * output only (a human may intentionally write JSX such as <Image />).
 */
export function escapeForMdx(md) {
  return mapOutsideCode(String(md || ""), (text) =>
    text
      .replace(/<(https?:\/\/[^>\s]+)>/g, "[$1]($1)")
      .replace(/<!--([\s\S]*?)-->/g, "")
      .replace(/</g, "&lt;")
      .replace(/\{/g, "\\{")
      .replace(/\}/g, "\\}")
  );
}

/** Clean one generated section body: drop echoed headings, demote H1/H2, trim. */
export function normalizeSectionBody(md, heading) {
  let text = String(md || "").replace(/\r\n/g, "\n").trim();
  // Remove wrapping ```markdown fences some models add.
  text = text.replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i, "$1").trim();
  const lines = text.split("\n");
  // Drop a leading heading that just repeats the section title.
  if (lines.length && /^#{1,3}\s+/.test(lines[0])) {
    const first = lines[0].replace(/^#{1,3}\s+/, "").trim().toLowerCase();
    if (!heading || first === heading.trim().toLowerCase() || /^(introduction|conclusion)$/i.test(first)) lines.shift();
  }
  text = lines.join("\n");
  // Within a section only H3+ is allowed.
  text = mapOutsideCode(text, (part) => part.replace(/^#{1,2}\s+/gm, "### "));
  return escapeForMdx(text.trim());
}

function yamlString(value) {
  // JSON strings are valid YAML double-quoted scalars.
  return JSON.stringify(String(value ?? ""));
}

/**
 * Build the complete .mdx file matching the existing content format.
 */
export function buildMdxFile({ frontMatter, body }) {
  const fm = frontMatter;
  const lines = [
    "---",
    `title: ${yamlString(fm.title)}`,
    `description: ${yamlString(fm.description)}`,
    `image: ${yamlString(fm.image)}`,
    `publishedAt: ${yamlString(fm.publishedAt)}`,
    `updatedAt: ${yamlString(fm.updatedAt)}`,
    `author: ${yamlString(fm.author)}`,
    `isPublished: ${fm.isPublished ? "true" : "false"}`,
    "tags:",
    ...(fm.tags || []).map((t) => `- ${yamlString(t)}`),
  ];
  if (fm.seoTitle) lines.push(`seoTitle: ${yamlString(fm.seoTitle)}`);
  if (fm.focusKeyword) lines.push(`focusKeyword: ${yamlString(fm.focusKeyword)}`);
  if (fm.keywords?.length) {
    lines.push("keywords:", ...fm.keywords.map((k) => `- ${yamlString(k)}`));
  }
  if (fm.imageAlt) lines.push(`imageAlt: ${yamlString(fm.imageAlt)}`);
  if (fm.faqs?.length) {
    lines.push(`faqs: ${JSON.stringify(fm.faqs.map((f) => ({ question: f.question, answer: f.answer })))}`);
  }
  lines.push("---", "", String(body || "").trim(), "");
  return lines.join("\n");
}

/** Compile with the real MDX compiler. Returns { ok, error?, line? }. */
export async function validateMdx(body) {
  try {
    await compile(String(body || ""), { remarkPlugins: [remarkGfm] });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err?.reason || err?.message || "Invalid MDX",
      line: err?.line ?? err?.place?.line ?? err?.place?.start?.line ?? null,
    };
  }
}

/**
 * Render Markdown to HTML for the preview pane. Raw HTML in the source is
 * dropped (remark-rehype default), so the preview cannot execute scripts.
 */
export async function renderPreviewHtml(markdown) {
  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(String(markdown || ""));
  return String(file);
}
