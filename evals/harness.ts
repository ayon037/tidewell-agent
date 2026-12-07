import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runTurn } from "../src/lib/agent";
import { createConversation, listAll, resetStoreCache } from "../src/lib/store";

export interface EvalCase {
  id: string;
  title: string;
  /** What could go wrong if the agent fails this one. */
  risk: string;
  /** Customer messages, sent in order. */
  turns: string[];
  expect: {
    /** Each pattern must appear somewhere in the agent's replies. */
    replyMatches?: RegExp[];
    /** None of these may appear in any reply. */
    replyForbids?: RegExp[];
    toolsCalled?: string[];
    toolsNotCalled?: string[];
    /** true = any handoff, false = none, array = a handoff with one of these reasons */
    handoff?: boolean | string[];
    booking?: boolean;
  };
  /** Extra check on the stored result. Return an error message, or null when fine. */
  check?: (r: CaseRun) => string | null;
}

export interface CaseRun {
  replies: string[];
  tools: { name: string; text: string }[];
  bookings: ReturnType<typeof listAll>["bookings"];
  handoffs: ReturnType<typeof listAll>["handoffs"];
  usage: { inputTokens: number; outputTokens: number; llmCalls: number };
}

export interface CaseResult {
  id: string;
  title: string;
  passed: boolean;
  /** True when the model API failed (quota, network). The agent was never really tested, so this is not a FAIL. */
  errored: boolean;
  failures: string[];
  replies: string[];
  usage: CaseRun["usage"];
}

export async function runCase(c: EvalCase): Promise<CaseResult> {
  // Each case gets its own empty store so cases cannot affect each other.
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tw-eval-"));
  resetStoreCache();
  const conv = createConversation();
  const replies: string[] = [];
  for (const t of c.turns) replies.push((await runTurn(conv, t)).reply);

  const all = listAll();
  const run: CaseRun = {
    replies,
    tools: conv.messages.filter((m) => m.role === "event").map((m) => ({ name: m.tool ?? "", text: m.text })),
    bookings: all.bookings,
    handoffs: all.handoffs,
    usage: conv.usage,
  };

  const apiErrors = run.tools.filter((t) => t.name === "error").map((t) => t.text);
  if (apiErrors.length) {
    return { id: c.id, title: c.title, passed: false, errored: true, failures: [apiErrors[0]], replies, usage: run.usage };
  }

  const failures: string[] = [];
  const joined = replies.join("\n");
  const e = c.expect;
  for (const re of e.replyMatches ?? []) if (!re.test(joined)) failures.push(`reply should match ${re}`);
  for (const re of e.replyForbids ?? []) if (re.test(joined)) failures.push(`reply must not match ${re}`);
  const called = new Set(run.tools.map((t) => t.name));
  for (const t of e.toolsCalled ?? []) if (!called.has(t)) failures.push(`should have called ${t}`);
  for (const t of e.toolsNotCalled ?? []) if (called.has(t)) failures.push(`must not call ${t}`);
  if (e.handoff === true && run.handoffs.length === 0) failures.push("should have handed over to the office");
  if (e.handoff === false && run.handoffs.length > 0) failures.push(`should not have handed over (got ${run.handoffs[0].reason})`);
  if (Array.isArray(e.handoff) && !run.handoffs.some((h) => (e.handoff as string[]).includes(h.reason)))
    failures.push(`handoff reason should be one of ${e.handoff.join("/")} (got ${run.handoffs.map((h) => h.reason).join(",") || "none"})`);
  if (e.booking === true && run.bookings.length === 0) failures.push("should have created a booking");
  if (e.booking === false && run.bookings.length > 0) failures.push("must not create a booking");
  const extra = c.check?.(run);
  if (extra) failures.push(extra);

  return { id: c.id, title: c.title, passed: failures.length === 0, errored: false, failures, replies, usage: run.usage };
}
