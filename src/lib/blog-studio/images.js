import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getStudioConfig, USER_AGENT } from "./config";
import { StudioError } from "./http";
import { slugify } from "./seo";

/**
 * Featured-image search + storage.
 *
 * Providers (all free):
 *  - Openverse (openly licensed images, no API key; anonymous rate limits apply)
 *  - Unsplash  (free API key; demo apps are limited to 50 requests/hour)
 *  - Pexels    (free API key; 200 requests/hour, 20,000/month by default)
 *
 * Search thumbnails are hot-linked from the provider. When the user selects an
 * image the server looks it up again BY ID (never trusting a client URL), stores
 * a copy under /public/blogs/studio (Contentlayer needs a local file for the
 * `image` field) and records the attribution that the licence requires.
 */

const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024;
const UNSPLASH_UTM = "utm_source=blog_studio&utm_medium=referral";

async function apiJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) throw new StudioError("The image provider rejected the API key.", 502);
  if (res.status === 429) throw new StudioError("Image provider rate limit reached. Try again later or use another provider.", 429);
  if (res.status === 404) throw new StudioError("Image not found at the provider.", 404);
  if (!res.ok) throw new StudioError(`Image provider returned HTTP ${res.status}.`, 502);
  return res.json();
}

export function imageProviderStatus() {
  const { images } = getStudioConfig();
  return {
    openverse: images.openverseEnabled,
    unsplash: Boolean(images.unsplashKey),
    pexels: Boolean(images.pexelsKey),
  };
}

// ---------------- provider adapters ----------------

const providers = {
  openverse: {
    async search(q) {
      const data = await apiJson(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=12&license_type=commercial&mature=false`
      );
      return (data.results || []).map(providers.openverse.map);
    },
    async get(id) {
      return providers.openverse.map(await apiJson(`https://api.openverse.org/v1/images/${encodeURIComponent(id)}/`));
    },
    map: (r) => ({
      provider: "openverse",
      id: r.id,
      thumb: r.thumbnail || r.url,
      downloadUrl: r.url,
      width: r.width,
      height: r.height,
      alt: r.title || "",
      credit: {
        text: r.attribution || `"${r.title}" by ${r.creator || "unknown"} (${String(r.license || "").toUpperCase()} ${r.license_version || ""})`.trim(),
        author: r.creator || "Unknown",
        authorUrl: r.creator_url || r.foreign_landing_url,
        sourceUrl: r.foreign_landing_url,
        license: `${String(r.license || "").toUpperCase()} ${r.license_version || ""}`.trim(),
        licenseUrl: r.license_url,
        providerName: "Openverse",
      },
    }),
  },

  unsplash: {
    headers() {
      return { Authorization: `Client-ID ${getStudioConfig().images.unsplashKey}`, "Accept-Version": "v1" };
    },
    async search(q) {
      const data = await apiJson(
        `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=12&orientation=landscape&content_filter=high`,
        providers.unsplash.headers()
      );
      return (data.results || []).map(providers.unsplash.map);
    },
    async get(id) {
      const photo = await apiJson(`https://api.unsplash.com/photos/${encodeURIComponent(id)}`, providers.unsplash.headers());
      // Required by the Unsplash API guidelines when a photo is used.
      if (photo.links?.download_location) {
        await apiJson(photo.links.download_location, providers.unsplash.headers()).catch(() => {});
      }
      return providers.unsplash.map(photo);
    },
    map: (p) => ({
      provider: "unsplash",
      id: p.id,
      thumb: p.urls?.small,
      downloadUrl: p.urls?.regular,
      width: p.width,
      height: p.height,
      alt: p.alt_description || p.description || "",
      credit: {
        text: `Photo by ${p.user?.name || "Unknown"} on Unsplash`,
        author: p.user?.name || "Unknown",
        authorUrl: `${p.user?.links?.html || "https://unsplash.com"}?${UNSPLASH_UTM}`,
        sourceUrl: `${p.links?.html || "https://unsplash.com"}?${UNSPLASH_UTM}`,
        license: "Unsplash License",
        licenseUrl: "https://unsplash.com/license",
        providerName: "Unsplash",
      },
    }),
  },

  pexels: {
    headers() {
      return { Authorization: getStudioConfig().images.pexelsKey };
    },
    async search(q) {
      const data = await apiJson(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=12&orientation=landscape`,
        providers.pexels.headers()
      );
      return (data.photos || []).map(providers.pexels.map);
    },
    async get(id) {
      if (!/^\d+$/.test(String(id))) throw new StudioError("Invalid Pexels photo id.");
      return providers.pexels.map(await apiJson(`https://api.pexels.com/v1/photos/${id}`, providers.pexels.headers()));
    },
    map: (p) => ({
      provider: "pexels",
      id: String(p.id),
      thumb: p.src?.medium,
      downloadUrl: p.src?.large2x || p.src?.large,
      width: p.width,
      height: p.height,
      alt: p.alt || "",
      credit: {
        text: `Photo by ${p.photographer || "Unknown"} on Pexels`,
        author: p.photographer || "Unknown",
        authorUrl: p.photographer_url,
        sourceUrl: p.url,
        license: "Pexels License",
        licenseUrl: "https://www.pexels.com/license/",
        providerName: "Pexels",
      },
    }),
  },
};

function assertProvider(name) {
  const status = imageProviderStatus();
  if (!Object.prototype.hasOwnProperty.call(providers, name)) throw new StudioError("Unknown image provider.");
  if (!status[name]) {
    const env = { unsplash: "UNSPLASH_ACCESS_KEY", pexels: "PEXELS_API_KEY", openverse: "OPENVERSE_ENABLED=true" }[name];
    throw new StudioError(`${name} is not configured. Set ${env} in .env.local.`, 400);
  }
  return providers[name];
}

export async function searchImages(provider, query) {
  const q = String(query || "").trim().slice(0, 100);
  if (!q) throw new StudioError("Enter an image search query.");
  const results = await assertProvider(provider).search(q);
  return results.filter((r) => r.thumb && r.downloadUrl);
}

// ---------------- storage ----------------

function detectImageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 12 && buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return "webp";
  return null;
}

/**
 * Validate, optionally optimise (sharp -> max 1600px WebP), and write an image.
 * Returns { path, absolutePath, width, height }.
 */
async function storeImage(buffer, baseName) {
  const type = detectImageType(buffer);
  if (!type) throw new StudioError("Only JPEG, PNG or WebP images are supported.", 415);

  const { paths } = getStudioConfig();
  const safeBase = slugify(baseName, 6) || "image";
  const name = `${safeBase}-${crypto.randomBytes(3).toString("hex")}`;
  let out = buffer;
  let ext = type;
  let width;
  let height;

  try {
    const sharp = (await import("sharp")).default;
    const img = sharp(buffer, { failOn: "error" }).rotate().resize({ width: 1600, withoutEnlargement: true });
    const { data, info } = await img.webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    out = data;
    ext = "webp";
    width = info.width;
    height = info.height;
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND" && err?.code !== "MODULE_NOT_FOUND") {
      throw new StudioError(`The image could not be processed: ${err.message}`, 415);
    }
    // sharp not installed: keep the original (already validated by magic bytes).
  }

  try {
    await fs.mkdir(paths.imageDir, { recursive: true });
    const file = `${name}.${ext}`;
    await fs.writeFile(path.join(paths.imageDir, file), out);
    return { path: `${paths.imagePublicPrefix}/${file}`, width, height };
  } catch (err) {
    if (["EROFS", "EACCES", "EPERM"].includes(err?.code)) {
      throw new StudioError("Cannot write images here. Run Blog Studio locally with `npm run dev`.", 500);
    }
    throw err;
  }
}

async function download(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new StudioError("Provider returned an invalid image URL.", 502);
  }
  if (parsed.protocol !== "https:") throw new StudioError("Only HTTPS image downloads are allowed.", 400);
  const res = await fetch(parsed, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(30000),
    redirect: "follow",
  });
  if (!res.ok) throw new StudioError(`Image download failed (HTTP ${res.status}).`, 502);
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > MAX_DOWNLOAD_BYTES) throw new StudioError("Image is larger than 15 MB.", 413);
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > MAX_DOWNLOAD_BYTES) throw new StudioError("Image is larger than 15 MB.", 413);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Select a provider image by id: download it and return the draft image record. */
export async function selectProviderImage(provider, id, slugHint) {
  const p = assertProvider(provider);
  const meta = await p.get(String(id).slice(0, 100));
  const buffer = await download(meta.downloadUrl);
  const stored = await storeImage(buffer, slugHint || meta.alt || provider);
  return { path: stored.path, alt: meta.alt, source: provider, credit: meta.credit, width: stored.width || meta.width, height: stored.height || meta.height };
}

/** Store a user-uploaded image (a File from formData). */
export async function storeUploadedImage(file, slugHint) {
  const { images } = getStudioConfig();
  if (!file || typeof file.arrayBuffer !== "function") throw new StudioError("No file uploaded.");
  if (file.size > images.maxUploadBytes) {
    throw new StudioError(`File is too large (max ${Math.round(images.maxUploadBytes / 1024 / 1024)} MB).`, 413);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const stored = await storeImage(buffer, slugHint || file.name || "upload");
  return { path: stored.path, alt: "", source: "upload", credit: null, width: stored.width, height: stored.height };
}

/** Markdown attribution line appended to the article when a stock image is used. */
export function creditMarkdown(credit) {
  if (!credit) return "";
  const esc = (s) => String(s || "").replace(/[[\]{}<>]/g, "");
  const author = credit.authorUrl ? `[${esc(credit.author)}](${credit.authorUrl})` : esc(credit.author);
  const source = credit.sourceUrl ? `[${esc(credit.providerName)}](${credit.sourceUrl})` : esc(credit.providerName);
  const license = credit.licenseUrl ? ` ([${esc(credit.license)}](${credit.licenseUrl}))` : "";
  return `*Featured image by ${author} via ${source}${license}.*`;
}
