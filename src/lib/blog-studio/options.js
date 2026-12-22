/** Shared (client + server) option lists for the Blog Studio. Pure module. */

export const TONES = {
  professional: "Professional and authoritative, but plain-spoken",
  conversational: "Conversational and friendly, like explaining to a colleague",
  technical: "Technical and precise, aimed at developers; include code examples where useful",
  educational: "Educational and step-by-step, aimed at beginners",
  persuasive: "Persuasive and benefit-focused, without hype or exaggeration",
  storytelling: "Narrative and engaging, using concrete scenarios",
};

export const LENGTHS = {
  short: { label: "Short (~800 words)", words: 800, sections: 4 },
  medium: { label: "Medium (~1,500 words)", words: 1500, sections: 6 },
  long: { label: "Long (~2,500 words)", words: 2500, sections: 8 },
};

export const IMAGE_PROVIDERS = ["openverse", "unsplash", "pexels"];
