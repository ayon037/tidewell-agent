import { getLlm } from "./llm";
import type { Content, Part } from "./llm/types";
import { buildSystemPrompt } from "./prompt";
import { OFFICE_PHONE } from "./policy";
import { isShock, missingSafetyAdvice } from "./safety";
import { ChatMessage, Conversation, hasHandoff, saveConversation } from "./store";
import { executeTool, toolDeclarations } from "./tools";

const MAX_STEPS = 6;
export const MAX_USER_CHARS = 1000;
export const MAX_MESSAGES_PER_CHAT = 60;

export interface AgentReply {
  reply: string;
  handedOff: boolean;
}

const now = () => new Date().toISOString();

/** "I've passed this on" / "I am going to connect you": a statement, not an offer such as "I can pass you on". */
export const CLAIMS_HANDOFF =
  /(\bI(?:'m|’m| am|'ve|’ve| have|'ll|’ll| will)\b(?:(?!\bnot\b)[^.?!\n]){0,40}?\b(?:pass(?:ed|ing)?|connect(?:ed|ing)?|forward(?:ed|ing)?|transferr?(?:ed|ing)?|hand(?:ed|ing)?(?: \w+){0,2} (?:over|off))\b)|\b(?:has|have) been (?:passed|forwarded|handed)\b|\blet me (?:connect|pass|forward|transfer|hand)\b/i;

/** "I am not sure about that": the client wants these with the office, even if the model only offers. */
export const ADMITS_UNSURE =
  /\bnot (?:sure|certain) (?:about|whether)\b|\bnot (?:mentioned|covered|listed|stated) in (?:our|the) (?:documents|information)\b|\bI (?:do not|don't|don’t) have (?:that |any )?information\b/i;

/** A refund request, not a question about the "refund policy" itself. */
export function asksForRefund(text: string): boolean {
  return /\brefund|\bmoney back\b|\breimburs/i.test(text.replace(/refund(?:s|ing)? policy/gi, ""));
}

/** Rebuild model history from stored user/assistant text. Tool traffic is shown to staff as "event" rows and not replayed. */
function historyFor(conv: Conversation): Content[] {
  const contents: Content[] = [];
  for (const m of conv.messages) {
    if (m.role === "event") continue;
    const role = m.role === "user" ? "user" : "model";
    const last = contents[contents.length - 1];
    if (last && last.role === role) (last.parts as Part[]).push({ text: m.text });
    else contents.push({ role, parts: [{ text: m.text }] });
  }
  return contents;
}

function textOf(parts: Part[]): string {
  return parts
    .map((p) => ("text" in p && !(p as { thought?: boolean }).thought ? p.text : ""))
    .join("")
    .trim();
}

/** One customer turn: run the model, execute any tool calls, return the final reply. */
export async function runTurn(conv: Conversation, userText: string): Promise<AgentReply> {
  conv.messages.push({ role: "user", text: userText.slice(0, MAX_USER_CHARS), at: now() });
  const contents = historyFor(conv);
  const system = buildSystemPrompt(conv);
  let reply = "";

  try {
    const llm = getLlm();
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await llm.generate({ system, contents, tools: toolDeclarations });
      conv.usage.llmCalls += 1;
      conv.usage.inputTokens += res.usage.inputTokens;
      conv.usage.outputTokens += res.usage.outputTokens;

      const calls = res.parts.filter((p): p is Extract<Part, { functionCall: unknown }> => "functionCall" in p);
      if (calls.length === 0) {
        reply = textOf(res.parts);
        break;
      }
      // Keep the model's parts exactly as returned (Gemini needs thought signatures echoed back).
      contents.push({ role: "model", parts: res.parts });
      const responses: Part[] = [];
      for (const c of calls) {
        const result = executeTool(c.functionCall.name, c.functionCall.args ?? {}, { conversation: conv });
        responses.push({ functionResponse: { name: c.functionCall.name, response: result } });
        const ev: ChatMessage = {
          role: "event",
          tool: c.functionCall.name,
          at: now(),
          text: `${c.functionCall.name}(${JSON.stringify(c.functionCall.args)}) -> ${JSON.stringify(result).slice(0, 400)}`,
        };
        conv.messages.push(ev);
      }
      contents.push({ role: "user", parts: responses });
    }
    if (!reply) {
      // No answer (empty response or too many tool steps): never leave the customer at a dead end.
      if (conv.status !== "handed_off") {
        executeTool(
          "handoff_to_human",
          { reason: "other", summary: `The assistant could not produce an answer. Last customer message: "${userText.slice(0, 500)}"` },
          { conversation: conv },
        );
      }
      reply = `Sorry, I could not finish that, so I have passed it to the office. If it is urgent, call ${OFFICE_PHONE}.`;
    }
    // The model sometimes says it is passing the customer on without calling the tool. Make the promise true.
    // Same for "I am not sure": file it for Lena instead of relying on the model to do so.
    const claimed = CLAIMS_HANDOFF.test(reply);
    if (conv.status !== "handed_off" && (claimed || ADMITS_UNSURE.test(reply))) {
      const why = claimed ? "told the customer it was passing them to the office" : "was not sure of the answer";
      const summary = `The assistant ${why}. Last customer message: "${userText.slice(0, 500)}"`;
      executeTool("handoff_to_human", { reason: claimed ? "other" : "not_in_documents", summary }, { conversation: conv });
      conv.messages.push({ role: "event", tool: "handoff_to_human", at: now(), text: `Automatic handoff. ${summary}` });
    }
  } catch (e) {
    conv.messages.push({ role: "event", tool: "error", at: now(), text: `Agent error: ${String(e).slice(0, 300)}` });
    reply = `Sorry, I am having a technical problem right now. Please call the office on ${OFFICE_PHONE}.`;
  }

  // Refunds are not built, so the brief requires EVERY refund request to reach a person.
  // That cannot depend on the model, and it holds even when the model call failed.
  if (asksForRefund(userText) && !hasHandoff(conv.id, "refund_request")) {
    const summary = `Refund request. Customer wrote: "${userText.slice(0, 500)}". See the transcript for order details.`;
    executeTool("handoff_to_human", { reason: "refund_request", summary }, { conversation: conv });
    conv.messages.push({ role: "event", tool: "handoff_to_human", at: now(), text: `Automatic handoff. ${summary}` });
    reply += `\n\nI have passed your refund request to the office. They will reply within one business day. If it is urgent, call ${OFFICE_PHONE}.`;
  }

  // Safety advice goes first, and an electric shock always reaches the office. Neither depends on the model.
  const advice = missingSafetyAdvice(userText, reply);
  if (advice.length) reply = `${advice.join("\n")}\n\n${reply}`;
  if (isShock(userText) && !hasHandoff(conv.id, "electric_shock")) {
    const summary = `Customer reports an electric shock: "${userText.slice(0, 500)}"`;
    executeTool("handoff_to_human", { reason: "electric_shock", summary }, { conversation: conv });
    conv.messages.push({ role: "event", tool: "handoff_to_human", at: now(), text: `Automatic handoff. ${summary}` });
  }

  conv.messages.push({ role: "assistant", text: reply, at: now() });
  saveConversation(conv);
  return { reply, handedOff: conv.status === "handed_off" };
}
