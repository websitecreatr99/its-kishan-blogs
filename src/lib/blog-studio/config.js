import path from "path";

/**
 * Central configuration for the AI Blog Studio.
 * Everything is read from environment variables at call time so changes to
 * .env.local are picked up after a dev-server restart. Server-only module.
 */

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getStudioConfig() {
  const env = process.env;
  const isDev = env.NODE_ENV === "development";
  const ROOT = process.cwd();

  return {
    // The studio writes files to disk, so it is meant to run locally.
    // Enabled automatically in `next dev`; production requires an explicit opt-in.
    enabled: env.BLOG_STUDIO_ENABLED
      ? bool(env.BLOG_STUDIO_ENABLED)
      : isDev,
    password: env.BLOG_STUDIO_PASSWORD || "",
    author: env.BLOG_STUDIO_AUTHOR || "KishanBlogs",

    llm: {
      provider: (env.LLM_PROVIDER || "ollama").toLowerCase(), // ollama | openai-compatible
      ollamaUrl: (env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, ""),
      ollamaModel: env.OLLAMA_MODEL || "llama3.1:8b",
      // Any OpenAI-compatible local server: LM Studio, llama.cpp server, vLLM, LocalAI, Jan...
      openaiUrl: (env.OPENAI_COMPATIBLE_BASE_URL || "http://127.0.0.1:1234/v1").replace(/\/+$/, ""),
      openaiModel: env.OPENAI_COMPATIBLE_MODEL || "",
      openaiKey: env.OPENAI_COMPATIBLE_API_KEY || "",
      contextWindow: int(env.LLM_CONTEXT_WINDOW, 8192),
      temperature: Number.isFinite(Number(env.LLM_TEMPERATURE)) && env.LLM_TEMPERATURE !== undefined
        ? Number(env.LLM_TEMPERATURE)
        : 0.7,
      // Per-request timeout for one LLM call (one article section), in ms.
      timeoutMs: int(env.LLM_TIMEOUT_MS, 10 * 60 * 1000),
    },

    research: {
      enabled: bool(env.RESEARCH_WIKIPEDIA_ENABLED, true),
      wikipediaLang: env.RESEARCH_WIKIPEDIA_LANG || "en",
    },

    images: {
      unsplashKey: env.UNSPLASH_ACCESS_KEY || "",
      pexelsKey: env.PEXELS_API_KEY || "",
      openverseEnabled: bool(env.OPENVERSE_ENABLED, true),
      maxUploadBytes: int(env.BLOG_STUDIO_MAX_UPLOAD_MB, 5) * 1024 * 1024,
    },

    paths: {
      root: ROOT,
      content: path.join(ROOT, "content"),
      publicDir: path.join(ROOT, "public"),
      // Images are stored under /public/blogs/studio so they work with Contentlayer's image field.
      imageDir: path.join(ROOT, "public", "blogs", "studio"),
      imagePublicPrefix: "/blogs/studio",
      data: path.join(ROOT, env.BLOG_STUDIO_DATA_DIR || ".blog-studio"),
    },
  };
}

export const USER_AGENT = "BlogStudio/1.0 (self-hosted blog writing assistant)";
