import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * A minimal HTTP server that speaks the Ollama /api/chat + /api/tags protocol
 * (streaming NDJSON) and the OpenAI-compatible SSE protocol. It lets the tests
 * exercise the real LLM client and generation pipeline end-to-end without
 * downloading a multi-GB model. `respond(messages, body)` returns the reply text.
 */
export async function startFakeLlmServer(respond, { models = [{ name: "test-model:latest", size: 1e9 }] } = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ models }));
    }
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ data: models.map((m) => ({ id: m.name })) }));
    }
    if (req.url === "/api/chat") {
      calls.push(body);
      if (!models.some((m) => m.name === body.model)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: `model '${body.model}' not found` }));
      }
      const text = await respond(body.messages, body);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      // stream in small chunks like the real server
      for (let i = 0; i < text.length; i += 40) {
        res.write(JSON.stringify({ message: { role: "assistant", content: text.slice(i, i + 40) }, done: false }) + "\n");
      }
      return res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n");
    }
    if (req.url === "/v1/chat/completions") {
      calls.push(body);
      const text = await respond(body.messages, body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (let i = 0; i < text.length; i += 40) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 40) } }] })}\n\n`);
      }
      return res.end("data: [DONE]\n\n");
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, calls, close: () => new Promise((r) => server.close(r)) };
}

/** Deterministic, prompt-aware replies used to drive the full generation pipeline. */
export function scriptedWriter(messages) {
  const prompt = messages[messages.length - 1].content;
  if (prompt.includes("Create a blog post outline")) {
    return JSON.stringify({
      title: "Python Generators Explained for Data Pipelines",
      angle: "Process large files with constant memory.",
      sections: [
        { heading: "What Python Generators Are", subheadings: ["The yield keyword"], points: ["lazy evaluation"] },
        { heading: "Building a Streaming Pipeline", subheadings: [], points: ["chaining generators"] },
        { heading: "Introduction", subheadings: [], points: [] }, // must be filtered out
        { heading: "Common Pitfalls", subheadings: ["Exhausted generators"], points: ["generators run once"] },
      ],
    });
  }
  if (prompt.includes("Write the introduction")) {
    return "Python generators let you process data lazily, one item at a time.\n\nIn this guide you will learn how python generators keep memory flat.";
  }
  if (prompt.includes("Section to write")) {
    const heading = prompt.match(/Section to write: "([^"]+)"/)[1];
    // echo the heading (should be stripped), use an H2 (should be demoted) and a JSX-breaking brace
    return `## ${heading}\n\nThis part explains ${heading.toLowerCase()} with a dict like {"a": 1} in prose.\n\n## A nested heading\n\n\`\`\`python\ndef gen():\n    yield {"k": 1}\n\`\`\`\n\nUse python generators when data does not fit in memory. They are simple, readable and efficient for streaming work.`;
  }
  if (prompt.includes("Write the closing section")) {
    return "Generators are a small feature with a large payoff. Try converting one list-building loop in your code today.";
  }
  if (prompt.includes("frequently asked questions")) {
    return "```json\n" + JSON.stringify({
      faqs: [
        { question: "Are python generators faster than lists?", answer: "Not always. Generators mainly save memory because they produce values on demand instead of building a full list in memory first." },
        { question: "Can I reuse a generator?", answer: "No. Once a generator is exhausted it stays exhausted. Create a new generator object by calling the generator function again." },
      ],
    }) + "\n```";
  }
  if (prompt.includes("Return ONLY JSON:\n{\n  \"seoTitle\"")) {
    return JSON.stringify({
      seoTitle: "Python Generators: Build Memory-Efficient Data Pipelines",
      metaDescription: "Learn how python generators stream data lazily so your pipelines use constant memory. Practical patterns, pitfalls and code you can reuse today.",
      focusKeyword: "python generators",
      relatedKeywords: ["yield keyword", "lazy evaluation"],
      tags: ["Python", "Data Engineering"],
      imageAlt: "Diagram of data flowing through a chain of Python generators",
      imageQuery: "data pipeline",
    });
  }
  return "Unexpected prompt";
}

/** Create an isolated fake project directory (content/, public/) and chdir into it. */
export async function makeTempProject() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "blog-studio-test-"));
  await fs.mkdir(path.join(dir, "content", "existing-python-post"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "content", "existing-python-post", "index.mdx"),
    `---\ntitle: "Python list tricks"\ndescription: "Tips for python lists"\nimage: "../../public/social-banner.png"\npublishedAt: "2024-01-01"\nupdatedAt: "2024-01-01"\nauthor: "Test"\nisPublished: true\ntags:\n- python\n---\n\n## Lists\n\nBody.\n`
  );
  await fs.mkdir(path.join(dir, "public"), { recursive: true });
  // 1x1 PNG
  await fs.writeFile(
    path.join(dir, "public", "social-banner.png"),
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64")
  );
  const prev = process.cwd();
  process.chdir(dir);
  return {
    dir,
    restore: async () => {
      process.chdir(prev);
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
