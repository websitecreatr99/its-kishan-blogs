import { test } from "node:test";
import assert from "node:assert/strict";
import matter from "gray-matter";

import { slugify, isValidSlug, analyzeSeo, parseFaqsFromMarkdown, buildFaqSchema, buildArticleSchema } from "../../src/lib/blog-studio/seo.js";
import { outlineToText, textToOutline, normalizeOutline } from "../../src/lib/blog-studio/outline.js";
import { escapeForMdx, normalizeSectionBody, buildMdxFile, validateMdx, renderPreviewHtml } from "../../src/lib/blog-studio/mdx.js";
import { parseJsonLoose } from "../../src/lib/blog-studio/llm.js";
import { assertStudioAccess, StudioError } from "../../src/lib/blog-studio/http.js";
import { isLive } from "../../src/utils/index.js";

// ---------------- SEO ----------------

test("slugify produces site-style slugs and drops stop words", () => {
  assert.equal(slugify("How to Use Python Generators for Data Pipelines!"), "use-python-generators-data-pipelines");
  assert.equal(slugify("RabbitMQ vs SQS"), "rabbitmq-vs-sqs");
  assert.equal(slugify("  Ünïcode & Symbols: C++ / C# "), "unicode-symbols-c-plus-plus-c-sharp");
  assert.ok(isValidSlug(slugify("日本語 only")) || slugify("日本語 only") === "only");
  assert.equal(isValidSlug("Bad Slug"), false);
  assert.equal(isValidSlug("../etc"), false);
});

const goodArticle = `Python generators let you stream data lazily without loading everything into memory at once.

## What python generators are

${"A generator yields values one at a time so memory stays flat. ".repeat(20)}

## Building pipelines

${"Chain small steps together and each one stays easy to test. ".repeat(20)} See [lists](/blogs/a) and [dicts](/blogs/b).

## Pitfalls

${"Remember that a generator can only be consumed once in a loop. ".repeat(20)}

## Frequently Asked Questions

### Are generators faster?

Not always, they mainly save memory.

### Can I reuse one?

No, create a new one by calling the function again.
`;

test("analyzeSeo passes a well-formed article", () => {
  const r = analyzeSeo({
    content: goodArticle,
    seo: {
      title: "Python Generators Explained",
      seoTitle: "Python Generators: Build Memory-Efficient Pipelines",
      description: "Learn how python generators stream data lazily so your pipelines use constant memory. Practical patterns, pitfalls and reusable code examples.",
      focusKeyword: "python generators",
      slug: "python-generators-explained",
      tags: ["python"],
    },
    faqs: parseFaqsFromMarkdown(goodArticle),
    image: { path: "/x.webp", alt: "alt" },
  });
  const byId = Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
  assert.equal(byId["title-length"], "pass");
  assert.equal(byId["meta-length"], "pass");
  assert.equal(byId["kw-title"], "pass");
  assert.equal(byId["kw-slug"], "pass");
  assert.equal(byId["kw-intro"], "pass");
  assert.equal(byId["kw-heading"], "pass");
  assert.equal(byId["structure"], "pass");
  assert.equal(byId["internal-links"], "pass");
  assert.equal(byId["faqs"], "pass");
  assert.ok(r.score >= 75, `score ${r.score}`);
});

test("analyzeSeo flags keyword stuffing, H1 in body, repetition and missing fields", () => {
  const stuffed = "# Big title\n\n" + "python generators python generators are great. ".repeat(40);
  const r = analyzeSeo({ content: stuffed, seo: { focusKeyword: "python generators" } });
  const byId = Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
  assert.equal(byId["kw-density"], "fail");
  assert.equal(byId["structure"], "warn");
  assert.equal(byId["repetition"], "fail");
  assert.equal(byId["meta-length"], "fail");
  assert.equal(byId["image"], "fail");
  assert.ok(r.score < 50, `score ${r.score}`);
});

test("FAQs are parsed from the body and turned into FAQPage schema", () => {
  const faqs = parseFaqsFromMarkdown(goodArticle + "\n## Another section\n\n### Not a FAQ\n\ntext");
  assert.equal(faqs.length, 2);
  assert.equal(faqs[0].question, "Are generators faster?");
  const schema = buildFaqSchema(faqs);
  assert.equal(schema["@type"], "FAQPage");
  assert.equal(schema.mainEntity[1].acceptedAnswer.text, "No, create a new one by calling the function again.");
  assert.equal(buildFaqSchema([]), null);
  assert.equal(buildFaqSchema(undefined), null);
  const article = buildArticleSchema({ title: "t", description: "d", datePublished: "2024-01-01", author: "A", keywords: ["k"] });
  assert.equal(article["@type"], "BlogPosting");
  assert.equal(article.keywords, "k");
});

// ---------------- outline ----------------

test("outline text round-trips and normalisation removes intro/conclusion sections", () => {
  const outline = {
    title: "T",
    angle: "A",
    sections: [
      { heading: "One", subheadings: ["1a"], points: ["p"] },
      { heading: "Two", subheadings: [], points: [] },
    ],
  };
  assert.deepEqual(textToOutline(outlineToText(outline)), outline);
  const n = normalizeOutline({ title: "T", sections: [{ heading: "Introduction" }, { heading: "## A" }, { heading: "B" }, { heading: "Conclusion" }] });
  assert.deepEqual(n.sections.map((s) => s.heading), ["A", "B"]);
  assert.throws(() => normalizeOutline({ title: "", sections: [] }));
});

// ---------------- MDX ----------------

test("escapeForMdx escapes JSX/expression characters but leaves code alone", () => {
  const md = 'Use {x} and <div> here, `{"inline": 1}` stays.\n\n```js\nconst a = {b: "<c>"};\n```\n\nSee <https://example.com>.';
  const out = escapeForMdx(md);
  assert.match(out, /Use \\\{x\\\} and &lt;div>/);
  assert.match(out, /`\{"inline": 1\}`/);
  assert.match(out, /const a = \{b: "<c>"\};/);
  assert.match(out, /\[https:\/\/example.com\]\(https:\/\/example.com\)/);
});

test("validateMdx rejects raw braces and accepts escaped AI output", async () => {
  const bad = await validateMdx("Hello {not valid js here");
  assert.equal(bad.ok, false);
  assert.ok(bad.error);
  const good = await validateMdx(escapeForMdx("Hello {not valid js here} and a < b"));
  assert.equal(good.ok, true, good.error);
});

test("normalizeSectionBody strips echoed heading and demotes H1/H2", () => {
  const out = normalizeSectionBody("## My Section\n\nText\n\n## Sub\n\n# Big\n\n```\n## not a heading\n```", "My Section");
  assert.ok(!out.includes("## My Section"));
  assert.match(out, /^### Sub$/m);
  assert.match(out, /^### Big$/m);
  assert.match(out, /^## not a heading$/m); // inside code block untouched
});

test("buildMdxFile writes front matter the site can parse (quotes, unicode, faqs)", async () => {
  const file = buildMdxFile({
    frontMatter: {
      title: 'Say "hi": a guide — with: colons',
      description: "It's #1",
      image: "../../public/blogs/studio/x.webp",
      publishedAt: "2026-01-02",
      updatedAt: "2026-01-02",
      author: "KishanBlogs",
      isPublished: true,
      tags: ["python", "ai: ml"],
      seoTitle: "SEO",
      focusKeyword: "kw",
      keywords: ["a", "b"],
      imageAlt: "alt",
      faqs: [{ question: 'Q "1"?', answer: "A: yes" }],
    },
    body: "## Hi\n\nBody",
  });
  const { data, content } = matter(file);
  assert.equal(data.title, 'Say "hi": a guide — with: colons');
  assert.equal(data.description, "It's #1");
  assert.equal(data.isPublished, true);
  assert.deepEqual(data.tags, ["python", "ai: ml"]);
  assert.deepEqual(data.faqs, [{ question: 'Q "1"?', answer: "A: yes" }]);
  assert.equal(content.trim(), "## Hi\n\nBody");
  assert.equal((await validateMdx(content)).ok, true);
});

test("preview HTML drops raw HTML / scripts", async () => {
  const html = await renderPreviewHtml("# T\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |");
  assert.ok(!html.includes("<script>"));
  assert.match(html, /<table>/);
});

// ---------------- LLM JSON parsing ----------------

test("parseJsonLoose handles fences and surrounding chatter", () => {
  assert.deepEqual(parseJsonLoose('Sure! ```json\n{"a":1}\n``` hope that helps'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Here: {"a":{"b":[1,2]}} done'), { a: { b: [1, 2] } });
  assert.equal(parseJsonLoose("no json"), null);
});

// ---------------- access control ----------------

function req(headers) {
  return { headers: new Headers(headers) };
}

test("studio access gate: disabled, CSRF header, localhost, password", () => {
  const env = { ...process.env };
  try {
    process.env.BLOG_STUDIO_ENABLED = "false";
    assert.throws(() => assertStudioAccess(req({ host: "localhost:3000", "x-blog-studio": "1" })), (e) => e instanceof StudioError && e.status === 404);

    process.env.BLOG_STUDIO_ENABLED = "true";
    delete process.env.BLOG_STUDIO_PASSWORD;
    assert.throws(() => assertStudioAccess(req({ host: "localhost:3000" })), (e) => e.status === 403);
    assert.throws(() => assertStudioAccess(req({ host: "evil.com", "x-blog-studio": "1" })), (e) => e.status === 403);
    assert.ok(assertStudioAccess(req({ host: "localhost:3000", "x-blog-studio": "1" })));
    assert.ok(assertStudioAccess(req({ host: "127.0.0.1:3000", "x-blog-studio": "1" })));

    process.env.BLOG_STUDIO_PASSWORD = "s3cret";
    assert.throws(() => assertStudioAccess(req({ host: "example.com", "x-blog-studio": "1" })), (e) => e.status === 401);
    assert.throws(() => assertStudioAccess(req({ host: "example.com", "x-blog-studio": "1", "x-studio-password": "nope" })), (e) => e.status === 401);
    assert.ok(assertStudioAccess(req({ host: "example.com", "x-blog-studio": "1", "x-studio-password": "s3cret" })));
  } finally {
    process.env = env;
  }
});

// ---------------- site: live post filter ----------------

test("isLive hides unpublished and future-dated posts only", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  assert.equal(isLive({ isPublished: true, publishedAt: "2024-04-01T00:00:00.000Z" }, now), true);
  assert.equal(isLive({ isPublished: true, publishedAt: "2026-06-02T00:00:00.000Z" }, now), false);
  assert.equal(isLive({ isPublished: false, publishedAt: "2024-04-01" }, now), false);
  assert.equal(isLive({ publishedAt: "2024-04-01" }, now), true);
});
