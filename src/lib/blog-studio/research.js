import dns from "dns/promises";
import net from "net";
import { getStudioConfig, USER_AGENT } from "./config";
import { StudioError } from "./http";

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

// ---------------------------------------------------------------------------
// Reference links: fetch pages the author supplies and extract their main text
// ---------------------------------------------------------------------------


export const MAX_REFERENCES = 3;
const REFERENCE_CHARS = 4000; // per page, keeps all 3 inside an 8k-token context
const MAX_PAGE_BYTES = 3 * 1024 * 1024;

/** True for loopback, private, link-local, CGNAT and other non-public addresses. */
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

/** Reject anything that is not a public http(s) URL (blocks requests into your own network). */
export async function assertPublicUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new StudioError(`"${String(raw).slice(0, 80)}" is not a valid URL.`);
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new StudioError(`Only http(s) links are supported: ${url.href}`);
  if (url.username || url.password) throw new StudioError("Links with embedded credentials are not allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new StudioError(`Could not resolve ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new StudioError(`${host} points to a private/local network address and cannot be fetched.`);
  }
  return url;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Dependency-free main-content extraction: title + readable text with headings and list items. */
export function extractReadableText(html) {
  const meta = (name) =>
    html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']*)["']`, "i"))?.[1] ||
    html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${name}["']`, "i"))?.[1];
  const rawTitle = decodeEntities(meta("og:title") || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim();
  // "PEP 255 – Simple Generators | peps.python.org" -> "PEP 255 – Simple Generators"
  const trimmed = rawTitle.replace(/\s+[|·»]\s+[^|·»]+$/, "").replace(/\s+[-–—]\s+[^-–—]{2,40}$/, (m) => (/\.\w{2,}|\b(docs|blog|wiki)\b/i.test(m) ? "" : m));
  const title = trimmed.length >= 10 ? trimmed : rawTitle;
  const description = decodeEntities(meta("og:description") || meta("description") || "").trim();

  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|button|template|figure)\b[\s\S]*?<\/\1>/gi, " ");
  const pick = (tag) => body.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*)<\\/${tag}>`, "i"))?.[1];
  body = pick("article") || pick("main") || pick("body") || body;

  const text = decodeEntities(
    body
      .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n${"#".repeat(Math.max(2, Number(n)))} `)
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<(pre)\b[^>]*>/gi, "\n```\n")
      .replace(/<\/pre>/gi, "\n```\n")
      .replace(/<\/(p|div|h[1-6]|li|tr|section|blockquote|table|ul|ol)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/[¶§]/g, "").replace(/[ \t\u00a0]+/g, " ").trim())
    // drop empty / boilerplate headings left over from page chrome
    .filter((l) => !/^#+\s*(navigation|table of contents|contents|on this page|related( posts| articles)?|share( this)?|comments?|menu|search)?\s*$/i.test(l))
    // keep headings, code fences and lines that look like real sentences (drops menus/buttons)
    .filter((l) => l.startsWith("#") || l.startsWith("```") || l.split(" ").length >= 6)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, description, text };
}

async function fetchPage(url, redirects = 0) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,text/plain;q=0.9" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
    if (redirects >= 3) throw new StudioError("Too many redirects.");
    const next = await assertPublicUrl(new URL(res.headers.get("location"), url).href);
    return fetchPage(next, redirects + 1);
  }
  if (!res.ok) throw new StudioError(`The site returned HTTP ${res.status}${res.status === 403 ? " (it blocks automated readers)" : ""}.`);
  const type = res.headers.get("content-type") || "";
  if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) throw new StudioError(`Unsupported content type (${type.split(";")[0] || "unknown"}). Use a normal web page.`);
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > MAX_PAGE_BYTES) break; // the beginning of the page is enough
    chunks.push(Buffer.from(chunk));
  }
  return { html: Buffer.concat(chunks).toString("utf8"), finalUrl: url.href, isText: /text\/plain/i.test(type) };
}

/**
 * Fetch up to 3 reference pages. Never throws for a single bad link: each
 * failure is reported in `errors` so the rest can still be used.
 * @returns {Promise<{sources:Array, errors:Array<{url:string,error:string}>}>}
 */
export async function fetchReferences(urls) {
  const unique = [...new Set((urls || []).map((u) => String(u).trim()).filter(Boolean))];
  if (!unique.length) throw new StudioError("Add at least one reference link.");
  if (unique.length > MAX_REFERENCES) throw new StudioError(`Use at most ${MAX_REFERENCES} reference links.`);

  const results = await Promise.allSettled(
    unique.map(async (raw) => {
      const url = await assertPublicUrl(raw);
      const { html, finalUrl, isText } = await fetchPage(url);
      const { title, description, text } = isText ? { title: "", description: "", text: html } : extractReadableText(html);
      const content = [description, text].filter(Boolean).join("\n\n");
      if (content.split(/\s+/).length < 80) {
        throw new StudioError("Could not read enough text from this page (it may need JavaScript or a login). Try another link.");
      }
      return {
        title: (title || new URL(finalUrl).hostname).slice(0, 200),
        url: finalUrl,
        extract: content.slice(0, REFERENCE_CHARS),
        source: "Reference link",
      };
    })
  );

  const sources = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") sources.push(r.value);
    else errors.push({ url: unique[i], error: r.reason instanceof StudioError ? r.reason.message : `Could not fetch the page (${r.reason?.message || "network error"}).` });
  });
  return { sources, errors };
}
