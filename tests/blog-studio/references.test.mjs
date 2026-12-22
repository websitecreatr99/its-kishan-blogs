import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { extractReadableText, isPrivateAddress, assertPublicUrl, fetchReferences } from "../../src/lib/blog-studio/research.js";
import { briefFromReferences, parseBrief } from "../../src/lib/blog-studio/generator.js";
import { researchBlock } from "../../src/lib/blog-studio/prompts.js";
import { startFakeLlmServer } from "./helpers.mjs";

const PAGE = `<!doctype html><html><head><title>Generators in Python | Example Docs</title>
<meta property="og:description" content="A practical tour of generator functions and the yield keyword.">
<script>var tracking = "should not appear";</script><style>.x{color:red}</style></head>
<body><nav><a href="/">Home</a> <a href="/docs">Docs</a></nav>
<header>Site header that should be dropped entirely from the text</header>
<article><h1>Generators &amp; iterators</h1>
<p>A generator function returns an iterator that produces values lazily, one at a time, when asked.</p>
<h2>Using yield</h2><p>Each time the function reaches a yield statement it pauses and hands a value back to the caller.</p>
<ul><li>Generators keep memory usage flat for very large inputs and streams.</li><li>Short</li></ul>
<pre>def gen():\n    yield 1</pre><button>Copy</button></article>
<footer>Copyright footer text that should also be dropped from the result</footer></body></html>`;

test("extractReadableText keeps article text and drops scripts, nav, header, footer", () => {
  const { title, description, text } = extractReadableText(PAGE);
  assert.equal(title, "Generators in Python", "site name suffix removed");
  assert.match(description, /yield keyword/);
  assert.match(text, /^## Generators & iterators$/m);
  assert.match(text, /^## Using yield$/m);
  assert.match(text, /^- Generators keep memory usage flat/m);
  assert.match(text, /produces values lazily/);
  for (const junk of ["tracking", "color:red", "Site header", "Copyright footer", "Home"]) {
    assert.ok(!text.includes(junk), `should drop "${junk}"`);
  }
  assert.ok(!text.includes("- Short"), "very short menu-like lines are dropped");
});

test("private / local addresses are recognised", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "151.101.1.69", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});

test("assertPublicUrl blocks non-http, credentials and local targets", async () => {
  await assert.rejects(assertPublicUrl("file:///etc/passwd"), /Only http/);
  await assert.rejects(assertPublicUrl("ftp://example.com/x"), /Only http/);
  await assert.rejects(assertPublicUrl("https://user:pw@example.com/"), /credentials/);
  await assert.rejects(assertPublicUrl("http://127.0.0.1:3000/api/studio/drafts"), /private\/local/);
  await assert.rejects(assertPublicUrl("http://localhost/"), /private\/local/);
  await assert.rejects(assertPublicUrl("http://169.254.169.254/latest/meta-data/"), /private\/local/);
  await assert.rejects(assertPublicUrl("not a url"), /not a valid URL/);
});

let local;
before(async () => {
  local = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(PAGE);
  });
  await new Promise((r) => local.listen(0, "127.0.0.1", r));
});
after(() => new Promise((r) => local.close(r)));

test("fetchReferences reports each bad link without failing the others, and enforces the limit", async () => {
  const { sources, errors } = await fetchReferences([`http://127.0.0.1:${local.address().port}/`, "notaurl"]);
  assert.equal(sources.length, 0);
  assert.equal(errors.length, 2);
  assert.match(errors[0].error, /private\/local/, "local servers can never be fetched");
  await assert.rejects(fetchReferences([]), /at least one/);
  await assert.rejects(fetchReferences(["https://a.com", "https://b.com", "https://c.com", "https://d.com"]), /at most 3/);
});

test("reference pages are labelled as the primary source in prompts, with a no-copying rule", () => {
  const block = researchBlock([
    { title: "Ref page", url: "https://example.com/a", extract: "ref text", source: "Reference link" },
    { title: "Wiki page", url: "https://en.wikipedia.org/wiki/X", extract: "wiki text", source: "Wikipedia" },
  ]);
  assert.match(block, /PRIMARY source/);
  assert.match(block, /never copy sentences/);
  assert.match(block, /\[R1\] Ref page/);
  assert.match(block, /\[1\] Wiki page/);
});

test("parseBrief keeps long reference extracts and http links", () => {
  const b = parseBrief({
    topic: "Topic here",
    research: [{ title: "R", url: "http://example.com/x", extract: "x".repeat(5000), source: "Reference link" }],
  });
  assert.equal(b.research.length, 1);
  assert.equal(b.research[0].extract.length, 4000);
});

test("briefFromReferences derives topic/keywords, and falls back to the page title", async () => {
  const sources = [{ title: "Generators in Python | Example Docs", url: "https://example.com", extract: "text", source: "Reference link" }];
  const good = await startFakeLlmServer(() =>
    JSON.stringify({ topic: "Using Python generators to stream large files", focusKeyword: "Python Generators", keywords: ["yield", "iterators"], audience: "Python developers", tone: "technical" })
  );
  const bad = await startFakeLlmServer(() => "I cannot do that");
  const env = { ...process.env };
  try {
    process.env.OLLAMA_BASE_URL = good.url;
    process.env.OLLAMA_MODEL = "test-model:latest";
    const b = await briefFromReferences(sources);
    assert.equal(b.topic, "Using Python generators to stream large files");
    assert.equal(b.focusKeyword, "python generators");
    assert.deepEqual(b.keywords, ["yield", "iterators"]);
    assert.equal(b.tone, "technical");

    process.env.OLLAMA_BASE_URL = bad.url;
    const f = await briefFromReferences(sources);
    assert.equal(f.topic, "Generators in Python", "site name suffix removed");
  } finally {
    process.env = env;
    await good.close();
    await bad.close();
  }
});
