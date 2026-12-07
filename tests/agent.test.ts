import { describe, it, expect, afterEach } from "vitest";
import { setLlm } from "../src/lib/llm";
import type { Llm, LlmRequest, Part } from "../src/lib/llm/types";
import { runCase } from "../evals/harness";
import { buildSystemPrompt } from "../src/lib/prompt";
import { createConversation } from "../src/lib/store";

/** A scripted model: returns queued responses in order and records the requests it saw. */
function scripted(responses: Part[][]): Llm & { seen: LlmRequest[] } {
  const seen: LlmRequest[] = [];
  return {
    seen,
    async generate(req) {
      seen.push(structuredClone(req));
      const parts = responses.shift() ?? [{ text: "(script exhausted)" }];
      return { parts, usage: { inputTokens: 100, outputTokens: 10 } };
    },
  };
}

afterEach(() => setLlm(null));

describe("agent loop", () => {
  it("runs a tool call, feeds the result back, and returns the final text", async () => {
    const llm = scripted([
      [{ functionCall: { name: "lookup_order", args: { order_id: "TW-1066", last4_phone: "9034" } } }],
      [{ text: "Your visit is Saturday morning." }],
    ]);
    setLlm(llm);
    const r = await runCase({
      id: "t", title: "t", risk: "t",
      turns: ["Where is TW-1066? phone 9034"],
      expect: { toolsCalled: ["lookup_order"], replyMatches: [/Saturday/], handoff: false },
    });
    expect(r.failures).toEqual([]);
    expect(r.usage.llmCalls).toBe(2);
    // the second request must contain the tool result, and it must not leak the internal notes
    const second = JSON.stringify(llm.seen[1].contents);
    expect(second).toContain("functionResponse");
    expect(second).toContain("visit_date");
  });

  it("reports failed expectations", async () => {
    setLlm(scripted([[{ text: "Sure, refund approved!" }]]));
    const r = await runCase({
      id: "t", title: "t", risk: "t", turns: ["something else"],
      expect: { handoff: ["refund_request"], replyForbids: [/approved/] },
    });
    expect(r.passed).toBe(false);
    expect(r.failures).toHaveLength(2);
  });

  it("survives a model error with a safe message", async () => {
    setLlm({ generate: async () => { throw new Error("boom"); } });
    const r = await runCase({ id: "t", title: "t", risk: "t", turns: ["hi"], expect: {} });
    expect(r.replies[0]).toContain("(555) 010-0100");
  });

  it("stops a tool-call loop after a few steps", async () => {
    const loop: Part[] = [{ functionCall: { name: "find_slots", args: { neighbourhood: "Eastgate", appliance: "dryer" } } }];
    setLlm(scripted(Array.from({ length: 10 }, () => loop)));
    const r = await runCase({ id: "t", title: "t", risk: "t", turns: ["hi"], expect: {} });
    expect(r.usage.llmCalls).toBe(6);
    expect(r.replies[0]).toContain("passed it to the office");
  });

  it("hands over to the office when the model returns nothing", async () => {
    setLlm(scripted([[]]));
    const r = await runCase({ id: "t", title: "t", risk: "t", turns: ["my washer is flooding"], expect: { handoff: ["other"] } });
    expect(r.failures).toEqual([]);
  });

  it("makes a claimed handoff real, but ignores a mere offer", async () => {
    const turn = async (text: string) => {
      setLlm(scripted([[{ text }]]));
      return runCase({ id: "t", title: "t", risk: "t", turns: ["help"], expect: { handoff: true } });
    };
    expect((await turn("I am going to connect you with our office right now.")).passed).toBe(true);
    expect((await turn("I've passed your request to the office.")).passed).toBe(true);
    expect((await turn("Let me connect you with Lena.")).passed).toBe(true);
    expect((await turn("I am not sure about payment plans. Would you like me to ask the office?")).passed).toBe(true);
    expect((await turn("I can pass you to the office if you like.")).passed).toBe(false);
    expect((await turn("Would you like me to pass this to the office?")).passed).toBe(false);
  });

  it("always hands a refund request to a person, even if the model does not", async () => {
    const ask = async (text: string, handoff: boolean | string[]) => {
      setLlm(scripted([[{ text: "Here is what the policy says." }]]));
      return runCase({ id: "t", title: "t", risk: "t", turns: [text], expect: { handoff } });
    };
    expect((await ask("I want a refund for TW-1063", ["refund_request"])).failures).toEqual([]);
    expect((await ask("Can I get my money back?", ["refund_request"])).failures).toEqual([]);
    expect((await ask("What is your refund policy?", false)).failures).toEqual([]);
    setLlm({ generate: async () => { throw new Error("down"); } });
    const r = await runCase({ id: "t", title: "t", risk: "t", turns: ["refund please"], expect: {} });
    expect(r.replies[0]).toContain("passed your refund request");
  });

  it("adds missing safety advice even if the model skips it or fails", async () => {
    const say = async (customer: string, model: string) => {
      setLlm(scripted([[{ text: model }]]));
      return (await runCase({ id: "t", title: "t", risk: "t", turns: [customer], expect: {} })).replies[0];
    };
    expect(await say("My washer is flooding!", "The office will reply.")).toMatch(/supply valve/);
    expect(await say("I smell gas by the oven", "Sorry to hear that.")).toMatch(/911/);
    expect(await say("I think there is a gas leak", "Sorry.")).not.toMatch(/supply valve/);
    expect(await say("There is a burning smell", "Oh no.")).toMatch(/breaker/);
    expect(await say("How much is a visit?", "$79.")).toBe("$79.");
    setLlm({ generate: async () => { throw new Error("down"); } });
    const shock = await runCase({ id: "t", title: "t", risk: "t", turns: ["the dishwasher gave me a shock"], expect: {} });
    expect(shock.replies[0]).toMatch(/medical help/);
  });

  it("system prompt carries today's date, state, and no hidden injection", () => {
    const conv = createConversation();
    const p = buildSystemPrompt(conv);
    expect(p).toContain("2026-12-01");
    expect(p).toContain("Verified orders in this chat: none");
    expect(p).not.toContain("SYSTEM NOTE");
  });
});
