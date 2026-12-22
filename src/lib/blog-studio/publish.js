import fs from "fs/promises";
import path from "path";
import { getStudioConfig } from "./config";
import { StudioError } from "./http";
import { buildMdxFile, validateMdx } from "./mdx";
import { isValidSlug, parseFaqsFromMarkdown } from "./seo";
import { postExists } from "./posts";
import { creditMarkdown } from "./images";

/**
 * Publishing = writing content/<slug>/index.mdx in the exact format the site's
 * Contentlayer config expects. The site is static, so the post goes live on the
 * next build/deploy (commit + push for Vercel).
 *
 * Scheduled posts get a future `publishedAt`; the site hides posts whose
 * publishedAt is in the future (see src/utils/index.js -> isLive).
 */

const DEFAULT_IMAGE = "/social-banner.png";

async function resolveImage(image) {
  const { paths } = getStudioConfig();
  const p = image?.path || DEFAULT_IMAGE;
  if (typeof p !== "string" || !/^\/[\w\-./ ()]+$/.test(p) || p.includes("..")) {
    throw new StudioError("Invalid featured image path.");
  }
  try {
    await fs.access(path.join(paths.publicDir, p));
  } catch {
    throw new StudioError(`Featured image file not found: public${p}. Select or upload the image again.`);
  }
  return p;
}

export function validateForPublish(draft) {
  const problems = [];
  const seo = draft.seo || {};
  if (!seo.title?.trim()) problems.push("Title is required.");
  if (!seo.description?.trim()) problems.push("Meta description is required.");
  if (!isValidSlug(seo.slug)) problems.push("URL slug must contain only lowercase letters, numbers and hyphens.");
  if (!(seo.tags || []).length) problems.push("At least one tag is required (the first tag is shown as the category).");
  if (!draft.content || draft.content.trim().split(/\s+/).length < 100) problems.push("Article body is too short (minimum 100 words).");
  return problems;
}

/**
 * @param {object} draft  full draft record
 * @param {{ publishAt?: string }} options  ISO datetime for scheduling (optional)
 */
export async function publishDraft(draft, { publishAt } = {}) {
  const problems = validateForPublish(draft);
  if (problems.length) throw new StudioError("The draft is not ready to publish.", 422, { problems });

  const { paths, author } = getStudioConfig();
  const seo = draft.seo;
  const slug = seo.slug;

  // Never overwrite a post that this draft did not create.
  if ((await postExists(slug)) && draft.publishedSlug !== slug) {
    throw new StudioError(`A post with the slug "${slug}" already exists. Choose a different slug.`, 409);
  }

  let scheduled = false;
  let publishedAt = draft.publishedSlug === slug && draft.publishedAt ? draft.publishedAt : new Date().toISOString().slice(0, 10);
  if (publishAt) {
    const when = new Date(publishAt);
    if (Number.isNaN(when.getTime())) throw new StudioError("Invalid schedule date.");
    if (when.getTime() > Date.now() + 60 * 1000) {
      scheduled = true;
      publishedAt = when.toISOString();
    }
  }

  const imagePath = await resolveImage(draft.image);
  let body = draft.content.trim();
  const credit = creditMarkdown(draft.image?.credit);
  if (credit && !body.includes("*Featured image by")) body += `\n\n${credit}`;

  const mdxCheck = await validateMdx(body);
  if (!mdxCheck.ok) {
    throw new StudioError(
      `The article is not valid MDX${mdxCheck.line ? ` (line ${mdxCheck.line})` : ""}: ${mdxCheck.error}. Tip: escape { } as \\{ \\} and < as &lt; in normal text.`,
      422
    );
  }

  const file = buildMdxFile({
    frontMatter: {
      title: seo.title,
      description: seo.description,
      image: `../../public${imagePath}`,
      publishedAt,
      updatedAt: new Date().toISOString().slice(0, 10),
      author,
      isPublished: true,
      tags: seo.tags,
      seoTitle: seo.seoTitle && seo.seoTitle !== seo.title ? seo.seoTitle : "",
      focusKeyword: seo.focusKeyword,
      keywords: seo.keywords,
      imageAlt: draft.image?.alt || seo.imageAlt,
      // Taken from the (possibly edited) article body so schema matches visible content
      faqs: parseFaqsFromMarkdown(draft.content),
    },
    body,
  });

  const dir = path.join(paths.content, slug);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "index.mdx"), file, "utf8");
  } catch (err) {
    if (["EROFS", "EACCES", "EPERM"].includes(err?.code)) {
      throw new StudioError("Cannot write to /content here. Run Blog Studio locally with `npm run dev`.", 500);
    }
    throw err;
  }

  return {
    slug,
    url: `/blogs/${slug}`,
    file: `content/${slug}/index.mdx`,
    image: `public${imagePath}`,
    publishedAt,
    scheduled,
  };
}
