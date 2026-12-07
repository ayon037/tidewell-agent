/* Run with: npm run eval
 * Options:  npm run eval -- --only gas-smell,vellmar    run a subset
 * Needs GEMINI_API_KEY in .env.local (or the environment). */
import fs from "node:fs";
import path from "node:path";
import { cases } from "./cases";
import { runCase, CaseResult } from "./harness";

// tiny .env loader so the command works on a fresh machine without extra packages
for (const f of [".env.local", ".env"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  const onlyArg = process.argv.indexOf("--only");
  const only = onlyArg > -1 ? process.argv[onlyArg + 1].split(",") : null;
  const selected = only ? cases.filter((c) => only.includes(c.id)) : cases;

  if (!process.env.GEMINI_API_KEY && (process.env.LLM_PROVIDER || "gemini") === "gemini") {
    console.error("GEMINI_API_KEY is missing. Copy .env.example to .env.local and add a key (free at aistudio.google.com/apikey).");
    process.exit(2);
  }

  const delay = Number(process.env.EVAL_DELAY_MS || 0); // raise this if your free tier rate-limits you
  const results: CaseResult[] = [];
  for (const c of selected) {
    process.stdout.write(`- ${c.id.padEnd(26)} `);
    let r: CaseResult;
    try {
      r = await runCase(c);
    } catch (e) {
      r = { id: c.id, title: c.title, passed: false, errored: true, failures: [`crashed: ${String(e)}`], replies: [], usage: { inputTokens: 0, outputTokens: 0, llmCalls: 0 } };
    }
    results.push(r);
    console.log(r.passed ? "PASS" : r.errored ? "ERROR (model API failed, not an agent failure)" : "FAIL");
    for (const f of r.failures) console.log(`    x ${f}`);
    if (!r.passed && !r.errored) for (const rep of r.replies) console.log(`    agent: ${rep.replace(/\s+/g, " ").slice(0, 220)}`);
    if (delay) await new Promise((res) => setTimeout(res, delay));
  }

  const passed = results.filter((r) => r.passed).length;
  const tokensIn = results.reduce((s, r) => s + r.usage.inputTokens, 0);
  const tokensOut = results.reduce((s, r) => s + r.usage.outputTokens, 0);
  const turns = selected.reduce((s, c) => s + c.turns.length, 0);
  const errored = results.filter((r) => r.errored).length;
  const tested = results.length - errored;
  console.log(`\nPass rate: ${passed}/${tested} tested (${tested ? Math.round((100 * passed) / tested) : 0}%)`);
  if (errored) console.log(`${errored} case(s) could not run because the model API failed. Re-run them with --only; the pass rate above is NOT complete.`);
  console.log(`Tokens: ${tokensIn} in / ${tokensOut} out over ${turns} customer messages`);

  const dir = path.join("evals", "results");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "latest.json"),
    JSON.stringify({ at: new Date().toISOString(), model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", passed, total: results.length, tokensIn, tokensOut, results }, null, 2),
  );
  process.exit(errored ? 2 : passed === results.length ? 0 : 1);
}

void main();
