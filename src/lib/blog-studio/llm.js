import { getStudioConfig } from "./config";
import { StudioError } from "./http";

/**
 * Provider-agnostic LLM client for free, self-hosted models.
 *
 *  - "ollama"            -> Ollama native API  (POST /api/chat, GET /api/tags)
 *  - "openai-compatible" -> any local server exposing /v1/chat/completions
 *                           (LM Studio, llama.cpp server, vLLM, LocalAI, Jan ...)
 *
 * Both are used in streaming mode: HTTP headers arrive immediately, so long
 * generations on a CPU do not trip Node's fetch header timeout.
 */

function providerConfig(override = {}) {
  const { llm } = getStudioConfig();
  const provider = override.provider || llm.provider;
  if (provider === "ollama") {
    return { ...llm, provider, baseUrl: llm.ollamaUrl, model: override.model || llm.ollamaModel };
  }
  if (provider === "openai-compatible") {
    return { ...llm, provider, baseUrl: llm.openaiUrl, model: override.model || llm.openaiModel };
  }
  throw new StudioError(`Unknown LLM_PROVIDER "${provider}". Use "ollama" or "openai-compatible".`, 500);
}

function connectionError(cfg, err) {
  const hint =
    cfg.provider === "ollama"
      ? `Is Ollama running? Start it with "ollama serve" and pull a model with "ollama pull ${cfg.model}".`
      : `Is your OpenAI-compatible server running at ${cfg.baseUrl}?`;
  return new StudioError(`Could not reach the ${cfg.provider} server at ${cfg.baseUrl}. ${hint}`, 503, {
    cause: err?.cause?.code || err?.message,
  });
}

/** Returns availability + installed models. Never throws. */
export async function getLlmStatus() {
  let cfg;
  try {
    cfg = providerConfig();
  } catch (e) {
    return { ok: false, provider: "unknown", error: e.message, models: [] };
  }
  const base = { provider: cfg.provider, baseUrl: cfg.baseUrl, defaultModel: cfg.model };
  try {
    const url = cfg.provider === "ollama" ? `${cfg.baseUrl}/api/tags` : `${cfg.baseUrl}/models`;
    const res = await fetch(url, {
      headers: cfg.openaiKey ? { Authorization: `Bearer ${cfg.openaiKey}` } : {},
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const models =
      cfg.provider === "ollama"
        ? (data.models || []).map((m) => ({ name: m.name, size: m.size }))
        : (data.data || []).map((m) => ({ name: m.id }));
    const hasDefault = !cfg.model || models.some((m) => m.name === cfg.model || m.name === `${cfg.model}:latest`);
    return {
      ...base,
      ok: true,
      models,
      warning:
        models.length === 0
          ? cfg.provider === "ollama"
            ? `No models installed. Run: ollama pull ${cfg.model}`
            : "The server reports no loaded models."
          : !hasDefault
            ? `Default model "${cfg.model}" is not installed. Pick an installed model or run: ollama pull ${cfg.model}`
            : undefined,
    };
  } catch (err) {
    return { ...base, ok: false, models: [], error: connectionError(cfg, err).message };
  }
}

/** Remove reasoning traces some models (e.g. qwen3, deepseek-r1) emit. */
function stripThinking(text) {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();
}

async function* readLines(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
}

/**
 * Send a chat request and return the full text.
 * @param {Array<{role:string, content:string}>} messages
 * @param {{ model?:string, json?:boolean, temperature?:number, maxTokens?:number, signal?:AbortSignal, onToken?:(t:string)=>void }} opts
 */
export async function chat(messages, opts = {}) {
  const cfg = providerConfig({ model: opts.model });
  if (!cfg.model) {
    throw new StudioError("No model configured. Set OPENAI_COMPATIBLE_MODEL or choose a model in the studio.", 400);
  }
  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const temperature = opts.temperature ?? cfg.temperature;

  let res;
  try {
    if (cfg.provider === "ollama") {
      res = await fetch(`${cfg.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          model: cfg.model,
          messages,
          stream: true,
          ...(opts.json ? { format: "json" } : {}),
          options: {
            temperature,
            num_ctx: cfg.contextWindow,
            ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}),
            repeat_penalty: 1.1,
          },
        }),
      });
    } else {
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.openaiKey ? { Authorization: `Bearer ${cfg.openaiKey}` } : {}),
        },
        signal,
        body: JSON.stringify({
          model: cfg.model,
          messages,
          stream: true,
          temperature,
          ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
          ...(opts.json ? { response_format: { type: "json_object" } } : {}),
        }),
      });
    }
  } catch (err) {
    if (err?.name === "TimeoutError") throw new StudioError("The model took too long to respond (LLM_TIMEOUT_MS).", 504);
    if (err?.name === "AbortError") throw new StudioError("Generation was cancelled.", 499);
    throw connectionError(cfg, err);
  }

  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error?.message || body?.error || "";
    } catch {}
    if (res.status === 404 && cfg.provider === "ollama") {
      throw new StudioError(`Model "${cfg.model}" is not installed. Run: ollama pull ${cfg.model}`, 400);
    }
    throw new StudioError(`The ${cfg.provider} server returned ${res.status}${detail ? `: ${detail}` : ""}`, 502);
  }

  let text = "";
  try {
    for await (const line of readLines(res.body)) {
      let token = "";
      if (cfg.provider === "ollama") {
        const data = JSON.parse(line);
        if (data.error) throw new StudioError(`Ollama error: ${data.error}`, 502);
        token = data.message?.content || "";
      } else {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") break;
        const data = JSON.parse(payload);
        token = data.choices?.[0]?.delta?.content || "";
      }
      if (token) {
        text += token;
        opts.onToken?.(token);
      }
    }
  } catch (err) {
    if (err instanceof StudioError) throw err;
    if (err?.name === "TimeoutError") throw new StudioError("The model took too long to respond (LLM_TIMEOUT_MS).", 504);
    if (err?.name === "AbortError") throw new StudioError("Generation was cancelled.", 499);
    throw new StudioError(`Lost connection to the model while generating: ${err.message}`, 502);
  }

  const clean = stripThinking(text);
  if (!clean) throw new StudioError("The model returned an empty response. Try again or pick another model.", 502);
  return clean;
}

/** Extract the first JSON object/array from model output. */
export function parseJsonLoose(text) {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const start = cleaned.search(/[[{]/);
  if (start < 0) return null;
  const open = cleaned[start];
  const close = open === "{" ? "}" : "]";
  const end = cleaned.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Ask for JSON and validate it. Retries once with a correction message
 * because small local models occasionally break the format.
 */
export async function chatJson(messages, validate, opts = {}) {
  let lastError = "";
  let convo = messages;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await chat(convo, { ...opts, json: true, temperature: opts.temperature ?? 0.4 });
    const parsed = parseJsonLoose(raw);
    if (parsed) {
      try {
        return validate(parsed);
      } catch (e) {
        lastError = e.message;
      }
    } else {
      lastError = "Response was not valid JSON.";
    }
    convo = [
      ...messages,
      { role: "assistant", content: raw.slice(0, 4000) },
      {
        role: "user",
        content: `That response could not be used (${lastError}). Reply again with ONLY valid JSON matching the requested shape. No commentary.`,
      },
    ];
  }
  throw new StudioError(`The model did not return usable JSON (${lastError}). Try again or use a larger model.`, 502);
}
