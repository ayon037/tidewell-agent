import type { Llm, LlmRequest, LlmResponse, Part } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gemini via plain REST: one fewer dependency, and the whole provider fits on one screen. */
export class GeminiLlm implements Llm {
  constructor(
    private apiKey: string,
    private model = "gemini-3.5-flash-lite",
  ) {}

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.contents,
      tools: [{ functionDeclarations: req.tools }],
      // The cap includes the model's internal reasoning. At 1024 a hard message could use it all and return nothing.
      generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
    };

    let lastError = "";
    // Free-tier keys hit 429/503 often (per-minute limits). Back off 4s, 8s, 16s, 30s before giving up.
    for (let attempt = 0; attempt < 5; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
          body: JSON.stringify(body),
        });
      } catch (e) {
        // A dropped connection is as temporary as a 503, so retry it the same way.
        lastError = `Gemini network error: ${String(e)}`;
        await sleep(Math.min(4000 * 2 ** attempt, 30000));
        continue;
      }
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        };
        const parts = (json.candidates?.[0]?.content?.parts ?? []) as Part[];
        const u = json.usageMetadata ?? {};
        return {
          parts,
          usage: { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
        };
      }
      lastError = `Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (res.status !== 429 && res.status < 500) break;
      await sleep(Math.min(4000 * 2 ** attempt, 30000));
    }
    throw new Error(lastError);
  }
}
