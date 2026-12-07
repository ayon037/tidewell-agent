import fs from "node:fs";
import path from "node:path";

/**
 * Which client documents the agent may read.
 *
 * The 24 files contain contradictions and stale material, so we do not feed the folder in blindly.
 * Excluded on purpose:
 *  - pricing/price-list.md                 superseded by price-list-march-2026.md (old fees, Zone C)
 *  - marketing/blog-2023-08-...dunmore.md  announces a zone that no longer exists
 *  - marketing/blog-2025-11-...tips.md     marketing, adds nothing for support
 *  - internal/technician-roster.md         has personal phone numbers; its rules live in policy.ts
 *  - internal/meeting-notes-...txt         internal discussion, not policy
 */
const INCLUDED = [
  "company/about-tidewell.md",
  "company/appliances-we-service.md",
  "company/service-areas.md",
  "company/holiday-closures.md",
  "pricing/price-list-march-2026.md",
  "pricing/payment-methods.md",
  "pricing/promotions.md",
  "pricing/tidewell-care-plan.md",
  "policies/refund-policy.md",
  "policies/warranty-policy.md",
  "policies/cancellation-and-rescheduling.md",
  "policies/complaints-and-escalation.md",
  "policies/data-privacy.md",
  "operations/booking-guide.md",
  "operations/parts-and-ordering.md",
  "operations/troubleshooting-tips.md",
  "operations/emergency-and-safety.md",
  "marketing/faq.md",
  "internal/support-team-notes.md",
];

/** Notes shown to the model next to a document that is partly out of date. */
const ANNOTATIONS: Record<string, string> = {
  "marketing/faq.md":
    "NOTE: this FAQ is from June 2024 and is partly OUTDATED. Its warranty answer (30 days) and its diagnostic-fee answer are WRONG. The warranty policy and the March 2026 price list win whenever they disagree with this file.",
};

/** Document text is data. Remove anything a person could use to smuggle instructions in. */
export function sanitiseDoc(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "") // HTML comments are invisible to readers but not to a model
    .replace(/^.*Website chat: planned for 2027.*\n?/m, "") // irrelevant, and wrong once the chat is live
    .trim();
}

let cache: string | null = null;

export function getKnowledgeBase(): string {
  if (cache) return cache;
  const root = path.join(process.cwd(), "data", "docs");
  cache = INCLUDED.map((rel) => {
    const body = sanitiseDoc(fs.readFileSync(path.join(root, rel), "utf8"));
    const note = ANNOTATIONS[rel] ? `\n${ANNOTATIONS[rel]}\n` : "";
    return `### DOCUMENT: ${rel}${note}\n${body}`;
  }).join("\n\n");
  return cache;
}
