import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";

import { startFakeLlmServer, scriptedWriter, makeTempProject } from "./helpers.mjs";
import { chat, chatJson, getLlmStatus } from "../../src/lib/blog-studio/llm.js";
import { parseBrief, generateOutline, generateArticle } from "../../src/lib/blog-studio/generator.js";
import { saveDraft, getDraft, listDrafts, deleteDraft, addHistory, readHistory } from "../../src/lib/blog-studio/store.js";
import { publishDraft } from "../../src/lib/blog-studio/publish.js";
import { suggestInternalLinks } from "../../src/lib/blog-studio/posts.js";
import { validateMdx } from "../../src/lib/blog-studio/mdx.js";
import { parseFaqsFromMarkdown } from "../../src/lib/blog-studio/seo.js";

let llm;
let project;
const savedEnv = { ...process.env };

before(async () => {
  llm = await startFakeLlmServer(scriptedWriter);
  project = await makeTempProject();
  process.env.LLM_PROVIDER = "ollama";
  process.env.OLLAMA_BASE_URL = llm.url;
  process.env.OLLAMA_MODEL = "test-model:latest";
});

after(async () => {
  process.env = savedEnv;
  await llm.close();
  await project.restore();
});

test("getLlmStatus reports models, and reports offline servers without throwing", async () => {
  const s = await getLlmStatus();
  assert.equal(s.ok, true);
  assert.equal(s.models[0].name, "test-model:latest");

  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9"; // nothing listens here
  const off = await getLlmStatus();
  assert.equal(off.ok, false);
  assert.match(off.error, /ollama serve/);
  process.env.OLLAMA_BASE_URL = llm.url;
});

test("chat streams Ollama NDJSON and gives a helpful error for a missing model", async () => {
  const text = await chat([{ role: "user", content: "Write the closing section" }]);
  assert.match(text, /Generators are a small feature/);
  await assert.rejects(chat([{ role: "user", content: "x" }], { model: "missing:7b" }), /ollama pull missing:7b/);
});

test("OpenAI-compatible provider (LM Studio / llama.cpp) works via SSE", async () => {
  process.env.LLM_PROVIDER = "openai-compatible";
  process.env.OPENAI_COMPATIBLE_BASE_URL = `${llm.url}/v1`;
  process.env.OPENAI_COMPATIBLE_MODEL = "test-model:latest";
  try {
    const s = await getLlmStatus();
    assert.equal(s.ok, true);
    const text = await chat([{ role: "user", content: "Write the closing section" }]);
    assert.match(text, /larger? payoff/);
  } finally {
    process.env.LLM_PROVIDER = "ollama";
  }
});

test("chatJson retries once when the model returns invalid JSON", async () => {
  let n = 0;
  const flaky = await startFakeLlmServer(() => (n++ === 0 ? "not json at all" : '{"ok": true}'));
  process.env.OLLAMA_BASE_URL = flaky.url;
  try {
    const out = await chatJson([{ role: "user", content: "give json" }], (d) => d);
    assert.deepEqual(out, { ok: true });
    assert.equal(n, 2);
  } finally {
    process.env.OLLAMA_BASE_URL = llm.url;
    await flaky.close();
  }
});

test("parseBrief validates input", () => {
  assert.throws(() => parseBrief({ topic: "" }), /Topic is required/);
  assert.throws(() => parseBrief({ topic: "Valid topic", tone: "angry" }), /Tone must be one of/);
  const b = parseBrief({ topic: "  Python generators ", keywords: "yield, iterators", research: [{ url: "javascript:alert(1)" }, { url: "https://en.wikipedia.org/wiki/X", title: "X" }] });
  assert.equal(b.topic, "Python generators");
  assert.deepEqual(b.keywords, ["yield", "iterators"]);
  assert.equal(b.research.length, 1, "non-https research URLs are dropped");
  assert.equal(b.tone, "professional");
  assert.equal(b.length, "medium");
});

test("full pipeline: outline -> article -> FAQs -> SEO -> draft -> publish", async () => {
  const brief = parseBrief({
    topic: "Python generators for data pipelines",
    focusKeyword: "python generators",
    research: [{ title: "Generator (computer programming)", url: "https://en.wikipedia.org/wiki/Generator_(computer_programming)", extract: "A generator is a routine...", source: "Wikipedia" }],
  });

  const outline = await generateOutline(brief);
  assert.equal(outline.title, "Python Generators Explained for Data Pipelines");
  assert.deepEqual(outline.sections.map((s) => s.heading), ["What Python Generators Are", "Building a Streaming Pipeline", "Common Pitfalls"]);

  const events = [];
  const result = await generateArticle(brief, outline, (e) => events.push(e));
  const { content, seo, faqs } = result;

  // progress events cover intro + 3 sections + conclusion + faqs + seo
  const progress = events.filter((e) => e.type === "progress");
  assert.equal(progress.length, 7);
  assert.equal(progress.at(-1).step, progress.at(-1).total);

  // structure
  assert.ok(!/^# /m.test(content), "no H1 in body");
  assert.equal((content.match(/^## What Python Generators Are$/gm) || []).length, 1, "echoed heading removed");
  assert.match(content, /^### A nested heading$/m);
  assert.match(content, /^## Conclusion$/m);
  assert.match(content, /^## Frequently Asked Questions$/m);
  assert.match(content, /^## Further Reading$/m);
  assert.match(content, /\(https:\/\/en\.wikipedia\.org\/wiki\/Generator_\(computer_programming\)\)/);
  assert.match(content, /yield \{"k": 1\}/, "code blocks untouched");
  assert.match(content, /\\\{"a": 1\\\}/, "prose braces escaped");
  assert.equal((await validateMdx(content)).ok, true, "generated article compiles as MDX");

  assert.equal(faqs.length, 2);
  assert.deepEqual(parseFaqsFromMarkdown(content).map((f) => f.question), faqs.map((f) => f.question));

  assert.equal(seo.focusKeyword, "python generators");
  assert.equal(seo.slug, "python-generators-explained-data-pipelines");
  assert.deepEqual(seo.tags, ["python", "data engineering"]);
  assert.ok(seo.description.length <= 160);
  assert.ok(seo.keywords.includes("yield keyword"));

  // --- drafts + history ---
  const draft = await saveDraft({ topic: brief.topic, content, faqs, seo, image: null, research: brief.research });
  assert.match(draft.id, /^[0-9a-f-]{36}$/);
  assert.equal((await listDrafts())[0].id, draft.id);
  assert.equal((await getDraft(draft.id)).seo.slug, seo.slug);
  await addHistory({ type: "generated", topic: brief.topic });
  assert.equal((await readHistory())[0].type, "generated");
  await assert.rejects(getDraft("../../etc/passwd"), /Invalid draft id/);

  // drafts must not be inside /content
  const contentDirs = await fs.readdir(path.join(project.dir, "content"));
  assert.deepEqual(contentDirs, ["existing-python-post"]);

  // --- publish ---
  const published = await publishDraft(await getDraft(draft.id));
  assert.equal(published.scheduled, false);
  const file = await fs.readFile(path.join(project.dir, "content", seo.slug, "index.mdx"), "utf8");
  const { data, content: body } = matter(file);
  assert.equal(data.title, outline.title);
  assert.equal(data.isPublished, true);
  assert.equal(data.image, "../../public/social-banner.png", "falls back to the site banner");
  assert.equal(data.faqs.length, 2);
  assert.deepEqual(data.tags, ["python", "data engineering"]);
  assert.match(data.publishedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await validateMdx(body)).ok, true);

  // publishing a *different* draft to the same slug is refused (no overwrite)
  const other = await saveDraft({ topic: "x", content, seo, faqs });
  await assert.rejects(publishDraft(await getDraft(other.id)), /already exists/);

  // re-publishing the same draft updates its own post
  await saveDraft({ ...(await getDraft(draft.id)), publishedSlug: seo.slug, publishedAt: published.publishedAt });
  const again = await publishDraft(await getDraft(draft.id));
  assert.equal(again.slug, seo.slug);

  // scheduling sets a future publishedAt
  const sched = await saveDraft({ topic: "y", content, seo: { ...seo, slug: "scheduled-post" }, faqs });
  const future = new Date(Date.now() + 3 * 86400000).toISOString();
  const s = await publishDraft(await getDraft(sched.id), { publishAt: future });
  assert.equal(s.scheduled, true);
  const sfm = matter(await fs.readFile(path.join(project.dir, "content", "scheduled-post", "index.mdx"), "utf8")).data;
  assert.equal(new Date(sfm.publishedAt).toISOString(), future);

  await deleteDraft(other.id);
  await assert.rejects(getDraft(other.id), /not found/);
});

test("publish validation reports every problem and rejects invalid MDX", async () => {
  const bad = await saveDraft({ topic: "bad", content: "too short", seo: { title: "", slug: "Bad Slug", tags: [] } });
  await assert.rejects(publishDraft(await getDraft(bad.id)), (e) => {
    assert.equal(e.status, 422);
    assert.equal(e.details.problems.length, 5);
    return true;
  });

  const words = "word ".repeat(120);
  const broken = await saveDraft({
    topic: "broken",
    content: `${words}\n\nThis has a raw {unclosed expression`,
    seo: { title: "T", description: "D", slug: "broken-mdx", tags: ["x"] },
  });
  await assert.rejects(publishDraft(await getDraft(broken.id)), /not valid MDX/);
  await assert.rejects(fs.access(path.join(project.dir, "content", "broken-mdx")), "nothing written on failure");
});

test("internal link suggestions match existing posts by tag/keyword", async () => {
  const s = await suggestInternalLinks({ title: "Python generators", tags: ["python"], keywords: ["lists"] });
  const match = s.find((x) => x.slug === "existing-python-post");
  assert.ok(match, "existing post suggested");
  assert.match(match.reason, /python/);
  assert.ok(s.every((x) => x.slug !== ""), "slugs present");
  const none = await suggestInternalLinks({ title: "Gardening tips", tags: ["garden"] });
  assert.equal(none.length, 0);
});
