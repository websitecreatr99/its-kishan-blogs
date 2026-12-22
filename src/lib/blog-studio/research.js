import { getStudioConfig, USER_AGENT } from "./config";

/**
 * Topic research using the free Wikipedia / MediaWiki APIs (no key required).
 * Results are real, attributable sources: each item keeps its URL so the UI can
 * clearly separate researched facts from AI-generated text.
 *
 * Wikimedia asks automated clients to send a descriptive User-Agent and to keep
 * request rates modest; we make at most 1 search + 4 summary requests per topic.
 */

const MAX_RESULTS = 4;

async function getJson(url, signal) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT, Accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * @returns {Promise<{ sources: Array<{title:string,url:string,extract:string,source:string}>, error?: string }>}
 */
export async function researchTopic(topic, { signal } = {}) {
  const { research } = getStudioConfig();
  if (!research.enabled) return { sources: [], error: "Wikipedia research is disabled (RESEARCH_WIKIPEDIA_ENABLED=false)." };

  const lang = research.wikipediaLang.replace(/[^a-z-]/gi, "") || "en";
  const api = `https://${lang}.wikipedia.org/w/api.php`;
  try {
    const search = await getJson(
      `${api}?action=query&list=search&format=json&srlimit=${MAX_RESULTS}&srprop=&origin=*&srsearch=${encodeURIComponent(topic)}`,
      signal
    );
    const titles = (search?.query?.search || []).map((r) => r.title).slice(0, MAX_RESULTS);
    if (titles.length === 0) return { sources: [], error: "Wikipedia had no matching articles for this topic." };

    const summaries = await Promise.allSettled(
      titles.map((t) =>
        getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, "_"))}`, signal)
      )
    );

    const sources = summaries
      .filter((s) => s.status === "fulfilled" && s.value?.extract && s.value?.type !== "disambiguation")
      .map((s) => ({
        title: s.value.title,
        url: s.value.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(s.value.title)}`,
        extract: String(s.value.extract).slice(0, 1200),
        source: "Wikipedia",
      }));

    return sources.length ? { sources } : { sources: [], error: "No usable Wikipedia summaries were found." };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { sources: [], error: `Wikipedia research failed: ${err.message}. You can still generate without it.` };
  }
}
