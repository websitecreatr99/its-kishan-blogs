import { TONES, LENGTHS } from "./options";

/**
 * Prompt builders. Kept separate from the pipeline so they can be tuned without
 * touching control flow. All prompts share the same honesty rules.
 */

const HONESTY_RULES = `Accuracy rules (mandatory):
- Do NOT invent statistics, percentages, prices, dates, version numbers, quotes, studies, surveys, people or organisations.
- Do NOT cite sources or write "according to ..." unless the fact appears in the RESEARCH NOTES provided.
- If you are not certain about a specific detail, explain the idea in general terms instead of guessing.
- Never claim personal experience you cannot have.`;

const STYLE_RULES = `Style rules:
- Write natural, human-sounding prose with varied sentence length. Prefer concrete examples over filler.
- Avoid clichés such as "in today's fast-paced world", "delve", "unlock the power", "game-changer", "in conclusion", "it's important to note".
- Use the focus keyword naturally; never stuff keywords.
- Do not repeat points already covered in earlier sections.
- Output GitHub-flavoured Markdown only. Do not use raw HTML or JSX.`;

export function systemPrompt() {
  return `You are an experienced blog writer and editor for a technology blog covering data science, AI, machine learning, Python and software development. You write clear, accurate, genuinely useful articles.

${HONESTY_RULES}

${STYLE_RULES}`;
}

export function researchBlock(sources = [], notes = "") {
  const parts = [];
  const refs = sources.filter((s) => s.source === "Reference link");
  const wiki = sources.filter((s) => s.source !== "Reference link");
  if (refs.length) {
    parts.push(
      "REFERENCE PAGES chosen by the author. These are your PRIMARY source: base the article's facts, steps and examples on them, " +
        "combine and organise them, and add genuine explanation. Rewrite everything in your own words - never copy sentences or paragraphs verbatim. " +
        "Do not mention or attribute claims to these pages in the text (they are credited in a reference list).\n" +
        refs.map((s, i) => `[R${i + 1}] ${s.title} (${s.url})\n${s.extract}`).join("\n\n")
    );
  }
  if (wiki.length) {
    parts.push(
      "Researched background (from Wikipedia; you may rely on these facts):\n" +
        wiki.map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.extract}`).join("\n\n")
    );
  }
  if (notes) parts.push(`Author's own notes (treat as accurate):\n${notes}`);
  return parts.length
    ? `RESEARCH NOTES\n${parts.join("\n\n")}`
    : "RESEARCH NOTES\n(none provided - rely only on well-established general knowledge and avoid specific figures)";
}

function brief(input) {
  const tone = TONES[input.tone] || TONES.professional;
  const length = LENGTHS[input.length] || LENGTHS.medium;
  return `Topic: ${input.topic}
Focus keyword: ${input.focusKeyword || input.topic}
Secondary keywords: ${(input.keywords || []).join(", ") || "(none)"}
Target audience: ${input.audience || "developers and tech enthusiasts"}
Tone: ${tone}
Target length: about ${length.words} words`;
}

export function outlinePrompt(input) {
  const length = LENGTHS[input.length] || LENGTHS.medium;
  return [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `${brief(input)}

${researchBlock(input.research, input.researchNotes)}

Create a blog post outline. Return ONLY JSON with this exact shape:
{
  "title": "compelling, specific headline under 65 characters that contains the focus keyword",
  "angle": "one sentence describing the unique angle / promise of the article",
  "sections": [
    { "heading": "H2 heading", "subheadings": ["optional H3", "optional H3"], "points": ["key point to cover", "..."] }
  ]
}
Requirements:
- ${length.sections} sections (do not include an introduction, conclusion or FAQ section - those are added separately).
- Headings must be specific and descriptive, not generic ("Overview", "Details").
- 0-3 subheadings per section and 2-4 points per section.`,
    },
  ];
}

export function introPrompt(input, outline) {
  return [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `${brief(input)}

${researchBlock(input.research, input.researchNotes)}

Article title: ${outline.title}
Angle: ${outline.angle || ""}
Sections that follow: ${outline.sections.map((s) => s.heading).join(" | ")}

Write the introduction (2-3 short paragraphs, 120-180 words). Hook the reader with a concrete problem or scenario, mention the focus keyword in the first two sentences, and tell the reader what they will learn. Do NOT add a heading. Output only the Markdown paragraphs.`,
    },
  ];
}

export function sectionPrompt(input, outline, index, previousTail) {
  const length = LENGTHS[input.length] || LENGTHS.medium;
  const perSection = Math.round((length.words - 350) / Math.max(outline.sections.length, 1));
  const section = outline.sections[index];
  const others = outline.sections
    .map((s, i) => `${i === index ? "-> " : "   "}${i + 1}. ${s.heading}`)
    .join("\n");
  return [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `${brief(input)}

${researchBlock(input.research, input.researchNotes)}

Article title: ${outline.title}
Full outline (you are writing the section marked ->):
${others}

Section to write: "${section.heading}"
Subheadings to use as ### headings: ${section.subheadings?.length ? section.subheadings.join(" | ") : "(optional - add only if helpful)"}
Points to cover: ${(section.points || []).join("; ") || "(use your judgement)"}
${previousTail ? `\nThe previous section ended with:\n"""${previousTail}"""\nContinue naturally without repeating it.` : ""}

Write about ${perSection} words for this section only.
- Do NOT write the "## ${section.heading}" heading itself; it is added automatically.
- Use ### for subheadings, never # or ##.
- Use bullet lists, numbered steps, tables or fenced code blocks where they genuinely help.
- Do not write an introduction or conclusion for the whole article.
Output only the Markdown body of this section.`,
    },
  ];
}

export function conclusionPrompt(input, outline) {
  return [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `${brief(input)}

Article title: ${outline.title}
Sections covered: ${outline.sections.map((s) => s.heading).join(" | ")}

Write the closing section (100-160 words): summarise the key takeaways in fresh words and give the reader one clear next step. Do NOT start with "In conclusion". Do NOT add a heading. Output only Markdown.`,
    },
  ];
}

export function faqPrompt(input, outline) {
  return [
    { role: "system", content: systemPrompt() },
    {
      role: "user",
      content: `${brief(input)}

${researchBlock(input.research, input.researchNotes)}

Article title: ${outline.title}
Sections: ${outline.sections.map((s) => s.heading).join(" | ")}

Write 4 frequently asked questions that real readers searching for this topic would ask, which are NOT already fully answered by the section headings. Answers must be 40-80 words, factual, plain text (no Markdown).
Return ONLY JSON: { "faqs": [ { "question": "...?", "answer": "..." } ] }`,
    },
  ];
}

export function seoPrompt(input, title, articleExcerpt) {
  return [
    {
      role: "system",
      content: "You are an SEO specialist. You write accurate, compelling metadata without clickbait or keyword stuffing. Reply with JSON only.",
    },
    {
      role: "user",
      content: `Topic: ${input.topic}
Preferred focus keyword: ${input.focusKeyword || "(choose the best one)"}
Article title: ${title}
Article excerpt:
"""${articleExcerpt}"""

Return ONLY JSON:
{
  "seoTitle": "50-60 characters, includes the focus keyword near the start",
  "metaDescription": "140-160 characters, includes the focus keyword, describes the concrete benefit, ends with a soft call to action",
  "focusKeyword": "2-4 word primary keyword phrase",
  "relatedKeywords": ["5-8 related search phrases / LSI keywords"],
  "tags": ["2-4 short lowercase blog category tags, e.g. python, machine learning"],
  "imageAlt": "concise, descriptive alt text (max 120 chars) for a featured image illustrating this article",
  "imageQuery": "2-4 word stock-photo search query for the featured image"
}`,
    },
  ];
}

/** Work out the brief (topic, keywords, audience) from the author's reference pages. */
export function briefFromReferencesPrompt(sources) {
  return [
    {
      role: "system",
      content: "You are an editor for a technology blog (data science, AI, machine learning, Python, software development). You plan original articles. Reply with JSON only.",
    },
    {
      role: "user",
      content: `The author wants ONE new, original blog post that draws on these reference pages:

${sources.map((s, i) => `[R${i + 1}] ${s.title} (${s.url})\n${s.extract.slice(0, 1500)}`).join("\n\n")}

Decide what the new post should be about: the common subject of the pages, with a useful angle for readers. Do not simply copy a page's title.
Return ONLY JSON:
{
  "topic": "specific article topic / working title, 6-14 words",
  "focusKeyword": "2-4 word phrase people would search for",
  "keywords": ["3-6 related search phrases"],
  "audience": "who the article is for, max 8 words",
  "tone": "one of: technical, educational, professional, conversational"
}`,
    },
  ];
}
