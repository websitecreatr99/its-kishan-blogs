import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getStudioConfig } from "./config";
import { StudioError } from "./http";

/**
 * File-based storage for drafts and generation history (JSON in .blog-studio/).
 * Drafts deliberately live OUTSIDE /content: the site renders every MDX file in
 * /content, so an unfinished draft there would become publicly reachable.
 */

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_HISTORY = 500;

function dirs() {
  const { paths } = getStudioConfig();
  return { drafts: path.join(paths.data, "drafts"), history: path.join(paths.data, "history.json") };
}

function fsError(err) {
  if (err?.code === "EROFS" || err?.code === "EACCES" || err?.code === "EPERM") {
    return new StudioError(
      "The file system is read-only here. Run Blog Studio locally with `npm run dev` (hosted deployments such as Vercel cannot save files).",
      500
    );
  }
  return err;
}

async function writeJsonAtomic(file, data) {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, file);
  } catch (err) {
    throw fsError(err);
  }
}

export function assertDraftId(id) {
  if (typeof id !== "string" || !ID_RE.test(id)) throw new StudioError("Invalid draft id.", 400);
  return id;
}

export async function listDrafts() {
  const { drafts } = dirs();
  let files = [];
  try {
    files = (await fs.readdir(drafts)).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const items = await Promise.all(
    files.map(async (f) => {
      try {
        const d = JSON.parse(await fs.readFile(path.join(drafts, f), "utf8"));
        return {
          id: d.id,
          title: d.seo?.title || d.topic,
          topic: d.topic,
          status: d.status,
          updatedAt: d.updatedAt,
          publishedSlug: d.publishedSlug || null,
          scheduledFor: d.scheduledFor || null,
          words: d.stats?.words || 0,
        };
      } catch {
        return null;
      }
    })
  );
  return items.filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function getDraft(id) {
  assertDraftId(id);
  try {
    return JSON.parse(await fs.readFile(path.join(dirs().drafts, `${id}.json`), "utf8"));
  } catch (err) {
    if (err?.code === "ENOENT") throw new StudioError("Draft not found.", 404);
    throw err;
  }
}

export async function saveDraft(draft) {
  const now = new Date().toISOString();
  const id = draft.id ? assertDraftId(draft.id) : crypto.randomUUID();
  let existing = null;
  if (draft.id) {
    try {
      existing = await getDraft(id);
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  const record = {
    ...existing,
    ...draft,
    id,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    status: draft.status || existing?.status || "draft",
  };
  await writeJsonAtomic(path.join(dirs().drafts, `${id}.json`), record);
  return record;
}

export async function deleteDraft(id) {
  assertDraftId(id);
  try {
    await fs.unlink(path.join(dirs().drafts, `${id}.json`));
  } catch (err) {
    if (err?.code === "ENOENT") throw new StudioError("Draft not found.", 404);
    throw fsError(err);
  }
}

export async function readHistory() {
  try {
    const data = JSON.parse(await fs.readFile(dirs().history, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// Serialise history writes inside this process so concurrent requests don't lose entries.
let historyQueue = Promise.resolve();

export function addHistory(entry) {
  const run = async () => {
    const history = await readHistory();
    history.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), ...entry });
    await writeJsonAtomic(dirs().history, history.slice(0, MAX_HISTORY));
  };
  historyQueue = historyQueue.then(run, run);
  return historyQueue.catch((err) => console.error("[blog-studio] history write failed", err));
}
