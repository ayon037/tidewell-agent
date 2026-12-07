/** Provider-neutral shapes. They mirror Gemini's content format because that is the first provider we support. */

export type Part =
  | { text: string; thought?: boolean; thoughtSignature?: string }
  | { functionCall: { name: string; args: Record<string, unknown> }; thoughtSignature?: string }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

export interface Content {
  role: "user" | "model";
  parts: Part[];
}

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: unknown;
}

export interface LlmRequest {
  system: string;
  contents: Content[];
  tools: readonly ToolDeclaration[];
}

export interface LlmResponse {
  parts: Part[];
  usage: { inputTokens: number; outputTokens: number };
}

export interface Llm {
  generate(req: LlmRequest): Promise<LlmResponse>;
}
