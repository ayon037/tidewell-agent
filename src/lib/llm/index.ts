import { GeminiLlm } from "./gemini";
import type { Llm } from "./types";

let override: Llm | null = null;

/** Tests and evals can inject a scripted model. */
export function setLlm(llm: Llm | null) {
  override = llm;
}

export function getLlm(): Llm {
  if (override) return override;
  const provider = process.env.LLM_PROVIDER || "gemini";
  if (provider === "gemini") {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not set. Copy .env.example to .env.local and add a key.");
    return new GeminiLlm(key, process.env.GEMINI_MODEL || "gemini-3.5-flash-lite");
  }
  throw new Error(`Unknown LLM_PROVIDER "${provider}"`);
}
