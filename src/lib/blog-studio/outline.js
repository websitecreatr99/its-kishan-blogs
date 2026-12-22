/**
 * Convert an outline object to/from an editable plain-text form. Pure module.
 *
 *   # Title
 *   > angle
 *   ## Section heading
 *   ### Sub heading
 *   - point to cover
 */

export function outlineToText(outline) {
  if (!outline) return "";
  const lines = [`# ${outline.title || ""}`];
  if (outline.angle) lines.push(`> ${outline.angle}`);
  for (const s of outline.sections || []) {
    lines.push("", `## ${s.heading}`);
    for (const sub of s.subheadings || []) lines.push(`### ${sub}`);
    for (const p of s.points || []) lines.push(`- ${p}`);
  }
  return lines.join("\n");
}

export function textToOutline(text) {
  const outline = { title: "", angle: "", sections: [] };
  let current = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^###\s+(.+)/))) {
      current?.subheadings.push(m[1].trim());
    } else if ((m = line.match(/^##\s+(.+)/))) {
      current = { heading: m[1].trim(), subheadings: [], points: [] };
      outline.sections.push(current);
    } else if ((m = line.match(/^#\s+(.+)/))) {
      outline.title = m[1].trim();
    } else if ((m = line.match(/^>\s*(.+)/))) {
      outline.angle = m[1].trim();
    } else if ((m = line.match(/^[-*]\s+(.+)/))) {
      current?.points.push(m[1].trim());
    }
  }
  return outline;
}

/** Validate/normalise an outline coming from the model or the editor. Throws on bad input. */
export function normalizeOutline(o, { maxSections = 12 } = {}) {
  if (!o || typeof o !== "object") throw new Error("Outline must be an object.");
  const title = String(o.title || "").trim().slice(0, 150);
  const sections = (Array.isArray(o.sections) ? o.sections : [])
    .map((s) => ({
      heading: String(s?.heading || "").replace(/^#+\s*/, "").trim().slice(0, 150),
      subheadings: (Array.isArray(s?.subheadings) ? s.subheadings : [])
        .map((x) => String(x || "").replace(/^#+\s*/, "").trim().slice(0, 150))
        .filter(Boolean)
        .slice(0, 5),
      points: (Array.isArray(s?.points) ? s.points : []).map((x) => String(x || "").trim().slice(0, 300)).filter(Boolean).slice(0, 6),
    }))
    .filter((s) => s.heading)
    .filter((s) => !/^(introduction|conclusion|faq|frequently asked questions|final thoughts)$/i.test(s.heading))
    .slice(0, maxSections);
  if (!title) throw new Error("Outline is missing a title.");
  if (sections.length < 2) throw new Error("Outline needs at least 2 sections.");
  return { title, angle: String(o.angle || "").trim().slice(0, 300), sections };
}
